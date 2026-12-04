import {
  BOOTSTRAP_ADMIN_EMAIL,
  checkEdgeRateLimit,
  computeLockoutDurationMs,
  DEFAULT_FIREBASE_PROJECT_ID,
  generateCsrfToken,
  generateResetToken,
  getConfiguredSessionSecret,
  getDefaultPermissionsForRole,
  hashPasswordArgon2id,
  isEmailNotificationConfigured,
  maskPhoneNumber,
  mintLiveKitToken,
  needsPasswordRehash,
  normalizePhoneNumber,
  parsePermissions,
  PRIMARY_ADMIN_E164,
  runLiveIntegrationsHealthCheck,
  sendAdminAlertEmail,
  sendResendEmail,
  sha256Hex,
  signSessionToken,
  timingSafeEqualStr,
  validatePasswordStrength,
  VerifiedFirebaseToken,
  verifyFirebaseIdToken,
  verifyPasswordHash,
  verifyRazorpayHmacHex,
  verifySessionToken,
} from '../_lib/security';
import { EriD1Store } from '../_lib/store';
import {
  AdmissionStatusValue,
  AuthAccountRow,
  CloudflareEnv,
  PagesEventContext,
  ServerBranchId,
  ServerBranchScope,
  ServerRole,
} from '../_lib/types';

interface AuthenticatedContext {
  uid: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
  phoneVerified: boolean;
  role: ServerRole;
  permissions: string[];
  branchId: ServerBranchId;
  branchScope: ServerBranchScope;
  displayName: string;
  accountStatus: 'active' | 'suspended';
  admissionStatus: AdmissionStatusValue;
  authSource: 'firebase' | 'eri_session';
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string | string[]>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      if (Array.isArray(v)) {
        for (const item of v) {
          headers.append(k, item);
        }
      } else {
        headers.set(k, v);
      }
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isOriginAllowedForCookieMutation(req: Request, env: CloudflareEnv): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const reqUrl = new URL(req.url);
    const forwardedHost = req.headers.get('x-forwarded-host') || req.headers.get('host') || reqUrl.host;
    if (parsedOrigin.host === forwardedHost) return true;
    if (env.CORS_ORIGIN) {
      const allowed = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
      if (allowed.includes(origin)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function ensureHttpsForPasswordAuth(req: Request): Response | null {
  const url = new URL(req.url);
  const xfProto = req.headers.get('x-forwarded-proto')?.toLowerCase();
  const hostHeader = (req.headers.get('x-forwarded-host') || req.headers.get('host') || url.hostname)
    .split(':')[0]
    .toLowerCase();
  const isLocalHost =
    hostHeader === 'localhost' || hostHeader === '127.0.0.1' || hostHeader === '[::1]' || hostHeader === '::1';
  if (isLocalHost) return null;
  if (xfProto === 'http' || url.protocol !== 'https:') {
    return jsonResponse({ error: 'Passwords must be submitted over HTTPS.' }, 403);
  }
  return null;
}

function buildSessionCookieHeaders(
  req: Request,
  env: CloudflareEnv,
  token: string,
  csrfToken = generateCsrfToken()
): { headers: string[]; csrfToken: string } {
  const url = new URL(req.url);
  const isHttps = url.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  const ttlSec = Math.max(1, Math.min(168, Number(env.SESSION_TTL_HOURS || 24))) * 3600;
  const suffix = isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  return {
    csrfToken,
    headers: [
      `eri_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${ttlSec}; ${suffix}`,
      `eri_csrf=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=${ttlSec}; ${suffix}`,
    ],
  };
}

function buildCsrfOnlyCookieHeader(req: Request, env: CloudflareEnv, csrfToken = generateCsrfToken()): { header: string; csrfToken: string } {
  const url = new URL(req.url);
  const isHttps = url.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  const ttlSec = Math.max(1, Math.min(168, Number(env.SESSION_TTL_HOURS || 24))) * 3600;
  const suffix = isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  return {
    csrfToken,
    header: `eri_csrf=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=${ttlSec}; ${suffix}`,
  };
}

function buildClearCookieHeaders(req: Request): string[] {
  const url = new URL(req.url);
  const isHttps = url.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  const suffix = isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  return [
    `eri_session=; Path=/; HttpOnly; Max-Age=0; ${suffix}`,
    `eri_csrf=; Path=/; Max-Age=0; ${suffix}`,
  ];
}

function toSafeBranch(raw: string | undefined): ServerBranchId {
  const val = String(raw || '').toLowerCase();
  if (val.includes('allalpatti')) return 'allalpatti';
  if (val.includes('online') || val.includes('global') || val.includes('igcse')) return 'online-global';
  return 'sobhan';
}

function isSafePublicUrlOrAssetPath(raw: string): boolean {
  const val = raw.trim();
  if (!val) return true;
  if (val.startsWith('/assets/') || val.startsWith('/uploads/')) {
    return !val.includes('..');
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val.length <= 2 * 1024 * 1024;
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeValidatedImageDataUrl(dataUrl: string): string {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Only PNG, JPEG, or WEBP base64 image uploads are permitted.');
  }
  if (match[2].length === 0 || match[2].length > 1024 * 1024) {
    throw new Error('Uploaded image must be under 750 KB for Cloudflare D1 storage or hosted via https URL.');
  }
  return dataUrl;
}

function sanitizeAccount(acc: AuthAccountRow) {
  return {
    uid: acc.uid,
    studentId: acc.student_id,
    displayName: acc.full_name,
    email: acc.email || '',
    phoneNumber: acc.phone_e164 || '',
    countryCode: acc.country_code || '+91',
    role: acc.role,
    permissions: parsePermissions(acc.permissions_json, acc.role),
    branchId: acc.branch_id,
    branchScope: acc.branch_scope,
    curriculum: acc.curriculum,
    classId: acc.class_id || '',
    subject: acc.subject || '',
    batchId: acc.batch_id || '',
    academicSession: acc.academic_session || '2026-27',
    learningMode: acc.learning_mode || '',
    guardianName: acc.guardian_name || '',
    country: acc.country || 'India',
    registrationMethod: acc.registration_method || '',
    phoneVerified: Boolean(acc.phone_verified),
    emailVerified: Boolean(acc.email_verified),
    admissionStatus: acc.admission_status,
    accountStatus: acc.account_status,
    enrollmentStatus:
      acc.admission_status === 'Admitted'
        ? 'enrolled'
        : acc.account_status === 'suspended' || acc.admission_status === 'Inactive'
        ? 'suspended'
        : 'pending_review',
    timezone: acc.branch_id === 'online-global' ? 'GST' : 'IST',
  };
}

function getClientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'edge-client'
  );
}

async function readJsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  const text = await req.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

async function resolveRequestAuth(
  req: Request,
  env: CloudflareEnv,
  store: EriD1Store | null
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  ctx?: AuthenticatedContext;
  decoded?: VerifiedFirebaseToken;
}> {
  const authHeader = req.headers.get('authorization') || '';
  let token = '';
  let usedCookie = false;

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookieTok = parseCookie(req.headers.get('cookie'), 'eri_session');
    if (cookieTok) {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        if (!isOriginAllowedForCookieMutation(req, env)) {
          return { ok: false, status: 403, error: 'Cross-origin cookie mutation rejected.' };
        }
        const csrfCookie = parseCookie(req.headers.get('cookie'), 'eri_csrf') || '';
        const csrfHeader = req.headers.get('x-csrf-token') || '';
        if (csrfCookie.length < 16 || !timingSafeEqualStr(csrfCookie, csrfHeader)) {
          return { ok: false, status: 403, error: 'Invalid or missing CSRF token.' };
        }
      }
      token = cookieTok;
      usedCookie = true;
    }
  }

  if (!token) {
    return { ok: false, status: 401, error: 'Missing authentication token.' };
  }

  const sessionPayload = await verifySessionToken(env, token);
  if (sessionPayload) {
    if (!store) {
      return { ok: false, status: 503, error: 'Database binding (DB) is not configured on Cloudflare Pages.' };
    }
    const account = await store.getAccountByUid(sessionPayload.uid);
    if (!account) {
      return { ok: false, status: 401, error: 'Session account no longer exists.' };
    }
    if (account.token_version !== sessionPayload.tokenVersion) {
      return { ok: false, status: 401, error: 'Session has been revoked or expired. Please sign in again.' };
    }
    if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
      return { ok: false, status: 403, error: 'Account is suspended or inactive.' };
    }
    return {
      ok: true,
      status: 200,
      ctx: {
        uid: account.uid,
        email: account.email || undefined,
        emailVerified: Boolean(account.email_verified),
        phoneNumber: account.phone_e164 || undefined,
        phoneVerified: Boolean(account.phone_verified),
        role: account.role,
        permissions: parsePermissions(account.permissions_json, account.role),
        branchId: account.branch_id,
        branchScope: account.branch_scope,
        displayName: account.full_name,
        accountStatus: account.account_status,
        admissionStatus: account.admission_status,
        authSource: 'eri_session',
      },
    };
  }

  if (usedCookie) {
    return { ok: false, status: 401, error: 'Invalid or expired ERI session cookie.' };
  }

  try {
    const projectId = env.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;
    const decoded = await verifyFirebaseIdToken(token, projectId);
    if (!decoded.email_verified) {
      return { ok: false, status: 403, error: 'Verified email authentication required.' };
    }

    const existingAcc = store
      ? (await store.getAccountByUid(decoded.uid)) ||
        (decoded.email ? await store.getAccountByEmail(decoded.email) : null)
      : null;

    if (existingAcc && (existingAcc.account_status === 'suspended' || existingAcc.admission_status === 'Inactive')) {
      return { ok: false, status: 403, error: 'Account is suspended or inactive.' };
    }

    const isBootstrapAdmin = Boolean(decoded.email_verified) && decoded.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
    const resolvedRole: ServerRole = isBootstrapAdmin ? 'admin' : existingAcc?.role || 'student';
    const resolvedBranchId: ServerBranchId = existingAcc?.branch_id || 'sobhan';
    const resolvedBranchScope: ServerBranchScope = isBootstrapAdmin ? 'all' : existingAcc?.branch_scope || 'none';

    return {
      ok: true,
      status: 200,
      decoded,
      ctx: {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: Boolean(decoded.email_verified),
        phoneNumber: decoded.phone_number,
        phoneVerified: Boolean(existingAcc?.phone_verified),
        role: resolvedRole,
        permissions: parsePermissions(existingAcc?.permissions_json, resolvedRole),
        branchId: resolvedBranchId,
        branchScope: resolvedBranchScope,
        displayName: existingAcc?.full_name || String(decoded.name || decoded.email || 'ERI User'),
        accountStatus: existingAcc?.account_status || 'active',
        admissionStatus: existingAcc?.admission_status || 'Pending Approval',
        authSource: 'firebase',
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 401,
      error: err instanceof Error ? err.message : 'Invalid or expired Firebase ID token.',
    };
  }
}

async function rateLimitOrRespond(
  req: Request,
  env: CloudflareEnv,
  scope: string,
  max: number,
  windowMs: number
): Promise<Response | null> {
  const res = await checkEdgeRateLimit(env.DB, `${scope}:${getClientIp(req)}`, max, windowMs);
  if (!res.allowed) {
    return jsonResponse(
      {
        error: `Too many requests. Please try again in ${res.retryAfterSec} seconds.`,
        retryAfterSec: res.retryAfterSec,
      },
      429,
      { 'Retry-After': String(res.retryAfterSec) }
    );
  }
  return null;
}

export async function onRequest(context: PagesEventContext<CloudflareEnv>): Promise<Response> {
  const { request: req, env } = context;
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  let store: EriD1Store | null = null;
  if (env.DB) {
    store = new EriD1Store(env.DB);
  }

  const requireDb = async (): Promise<EriD1Store> => {
    if (!store) {
      throw new Error(
        'Cloudflare D1 database binding "DB" is not configured. Bind your D1 database as DB in Cloudflare Pages Settings -> Functions.'
      );
    }
    await store.ensureReady();
    return store;
  };

  try {
    // =========================================================================
    // HEALTH & CAPABILITIES (Works even before DB check if static probe)
    // =========================================================================

    if (method === 'GET' && path === '/api/health') {
      const firebaseProjectId = env.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;
      let dbConnected = false;
      if (store) {
        try {
          await store.ensureReady();
          await store.db.prepare('SELECT 1 AS ok').first();
          dbConnected = true;
        } catch {
          dbConnected = false;
        }
      }
      return jsonResponse({
        status: dbConnected ? 'ok' : 'degraded',
        service: 'eri-edtech-api',
        runtime: 'cloudflare-pages-functions',
        firebaseProjectId,
        databaseConnected: dbConnected,
        sessionSecretConfigured: Boolean(getConfiguredSessionSecret(env)),
      });
    }

    if (method === 'GET' && path === '/api/auth/capabilities') {
      const razorpayEnabled = Boolean(
        env.RAZORPAY_ENABLED === 'true' && env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim()
      );
      return jsonResponse({
        firebasePhoneClientEnabled: false,
        smsOtpConfigured: false,
        smsProviderName: 'none',
        internationalSmsEnabled: false,
        allowedSmsCountries: [],
        otpAuthDisabled: true,
        adminAssistedResetEnabled: true,
        emailVerificationEnabled: true,
        emailNotificationsConfigured: isEmailNotificationConfigured(env),
        razorpayEnabled,
        livekitEnabled: Boolean(
          env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim()
        ),
      });
    }

    if (method === 'GET' && path === '/api/auth/csrf') {
      const existing = parseCookie(req.headers.get('cookie'), 'eri_csrf');
      if (existing && existing.length >= 16) {
        return jsonResponse({ csrfToken: existing });
      }
      const csrf = buildCsrfOnlyCookieHeader(req, env);
      return jsonResponse({ csrfToken: csrf.csrfToken }, 200, { 'Set-Cookie': csrf.header });
    }

    // Initialize D1 schema idempotently for DB-backed routes
    if (store) {
      await store.ensureReady();
    }

    const requireAuth = async (): Promise<{ ctx: AuthenticatedContext } | Response> => {
      const resolved = await resolveRequestAuth(req, env, store);
      if (!resolved.ok || !resolved.ctx) {
        return jsonResponse({ error: resolved.error || 'Unauthorized' }, resolved.status);
      }
      return { ctx: resolved.ctx };
    };

    const requireAdmin = async (): Promise<{ ctx: AuthenticatedContext } | Response> => {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      if (auth.ctx.role !== 'admin') {
        return jsonResponse({ error: 'Administrator privileges required.' }, 403);
      }
      return auth;
    };

    const requireStaffOrAdmin = async (): Promise<{ ctx: AuthenticatedContext } | Response> => {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      if (auth.ctx.role !== 'admin' && auth.ctx.role !== 'teacher') {
        return jsonResponse({ error: 'Staff or Administrator privileges required.' }, 403);
      }
      return auth;
    };

    const hasPermission = (ctx: AuthenticatedContext | undefined, permission: string): boolean => {
      if (!ctx) return false;
      if (ctx.role === 'admin' || ctx.permissions.includes('*')) return true;
      return ctx.permissions.includes(permission);
    };

    // =========================================================================
    // INTEGRATION STATUS & ADMIN LIVE INTEGRATION HEALTH DASHBOARD
    // =========================================================================

    if (method === 'GET' && path === '/api/integrations/status') {
      const auth = await requireStaffOrAdmin();
      if (auth instanceof Response) return auth;
      const razorpayEnabled = env.RAZORPAY_ENABLED === 'true';
      return jsonResponse({
        geminiConfigured: Boolean(env.GEMINI_API_KEY?.trim()),
        razorpayConfigured: Boolean(
          razorpayEnabled && env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim()
        ),
        razorpayEnabled,
        razorpayWebhookConfigured: Boolean(razorpayEnabled && env.RAZORPAY_WEBHOOK_SECRET?.trim()),
        whatsappConfigured: Boolean(env.WHATSAPP_ACCESS_TOKEN?.trim() && env.WHATSAPP_PHONE_NUMBER_ID?.trim()),
        livekitConfigured: Boolean(
          env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim()
        ),
        smsOtpConfigured: false,
        smsProviderName: 'none',
        internationalSmsEnabled: false,
        emailNotificationsConfigured: isEmailNotificationConfigured(env),
        firebasePhoneClientEnabled: false,
      });
    }

    if (
      (method === 'GET' && path === '/api/admin/integrations/health') ||
      (method === 'POST' && path === '/api/admin/integrations/health/probe')
    ) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const probeLive = method === 'POST' || url.searchParams.get('live') === 'true';
      const report = await runLiveIntegrationsHealthCheck(env, {
        probeLive,
        checkDatabase: async () => {
          const t0 = Date.now();
          if (!store) {
            return {
              ok: false,
              detail: 'Cloudflare D1 binding "DB" is not attached.',
              latencyMs: Date.now() - t0,
            };
          }
          try {
            const row = await store.db.prepare('SELECT COUNT(*) AS cnt FROM auth_accounts').first<{ cnt: number }>();
            return {
              ok: true,
              detail: `D1 query succeeded (${Number(row?.cnt || 0)} auth account(s)).`,
              latencyMs: Date.now() - t0,
            };
          } catch (err) {
            return {
              ok: false,
              detail: err instanceof Error ? err.message : 'D1 query failed',
              latencyMs: Date.now() - t0,
            };
          }
        },
      });
      if (probeLive && store) {
        await store.writeAuditLog({
          actorUid: auth.ctx.uid,
          actorRole: auth.ctx.role,
          action: 'ADMIN_INTEGRATION_HEALTH_PROBE',
          targetPath: 'admin/integrations/health',
          branchId: 'all',
          details: `Overall: ${report.overall}`,
        });
      }
      return jsonResponse(report);
    }

    if (method === 'POST' && path === '/api/admin/email/test') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const recipient = env.ADMIN_ALERT_EMAIL?.trim();
      if (!isEmailNotificationConfigured(env) || !recipient) {
        return jsonResponse(
          { error: 'Resend email alerts are not fully configured (RESEND_API_KEY, NOTIFY_FROM_EMAIL, ADMIN_ALERT_EMAIL).' },
          503
        );
      }
      const res = await sendResendEmail(env, {
        to: [recipient],
        subject: '[ERI] Integration Health Verification Email',
        text: `Verified Resend delivery from Education Revolution Institute backend at ${new Date().toISOString()}. Triggered by ${auth.ctx.uid}.`,
      });
      if (res.status !== 'sent' || !res.id) {
        return jsonResponse({ sent: false, error: res.error || 'Resend rejected the test email.' }, 502);
      }
      return jsonResponse({ sent: true, messageId: res.id });
    }

    // =========================================================================
    // SESSION & AUTHENTICATION
    // =========================================================================

    if (method === 'GET' && path === '/api/auth/session') {
      const resolved = await resolveRequestAuth(req, env, store);
      if (!resolved.ok || !resolved.ctx) {
        return jsonResponse({ authenticated: false, error: resolved.error }, 401);
      }
      const acc = store ? await store.getAccountByUid(resolved.ctx.uid) : null;
      return jsonResponse({
        authenticated: true,
        user: acc
          ? sanitizeAccount(acc)
          : {
              uid: resolved.ctx.uid,
              displayName: resolved.ctx.displayName,
              email: resolved.ctx.email || '',
              emailVerified: resolved.ctx.emailVerified,
              role: resolved.ctx.role,
              permissions: resolved.ctx.permissions,
              branchId: resolved.ctx.branchId,
              branchScope: resolved.ctx.branchScope,
              accountStatus: resolved.ctx.accountStatus,
              admissionStatus: resolved.ctx.admissionStatus,
            },
      });
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      const resolved = await resolveRequestAuth(req, env, store);
      const body = await readJsonBody<{ revokeAll?: boolean }>(req).catch(() => ({} as { revokeAll?: boolean }));
      if (resolved.ok && resolved.ctx && body.revokeAll === true && store) {
        await store.db
          .prepare('UPDATE auth_accounts SET token_version = token_version + 1, updated_at = ? WHERE uid = ?')
          .bind(store.nowIso(), resolved.ctx.uid)
          .run();
      }
      return jsonResponse({ loggedOut: true }, 200, { 'Set-Cookie': buildClearCookieHeaders(req) });
    }

    // MODULE 1: SUPER ADMIN AUTH (+91 7319785754)
    if (method === 'GET' && path === '/api/auth/admin/status') {
      const dbStore = await requireDb();
      const initialized = await dbStore.hasInitializedAdmin(PRIMARY_ADMIN_E164);
      return jsonResponse({
        initialized,
        countryCode: '+91',
        maskedMobile: maskPhoneNumber(PRIMARY_ADMIN_E164),
      });
    }

    if (method === 'POST' && path === '/api/auth/admin/setup') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'admin_setup', 5, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const {
        phoneNumber,
        countryCode = '+91',
        fullName = 'ERI Super Administrator',
        password,
        confirmPassword,
      } = await readJsonBody<{
        phoneNumber?: string;
        countryCode?: string;
        fullName?: string;
        password?: string;
        confirmPassword?: string;
      }>(req);

      const normalized = normalizePhoneNumber(countryCode, String(phoneNumber || ''));
      if (normalized.e164 !== PRIMARY_ADMIN_E164) {
        return jsonResponse(
          {
            error:
              'Public admin registration is disabled. Initial setup is restricted to the authorized Super Admin number.',
          },
          403
        );
      }
      if (await dbStore.hasInitializedAdmin(PRIMARY_ADMIN_E164)) {
        return jsonResponse(
          { error: 'Super Admin account is already initialized. Please sign in.' },
          409
        );
      }
      if (!password || password !== confirmPassword) {
        return jsonResponse({ error: 'Password and Confirm Password must match.' }, 400);
      }
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return jsonResponse({ error: strength.message }, 400);
      }

      const hash = await hashPasswordArgon2id(password);
      const now = dbStore.nowIso();
      const uid = 'admin_super_7319785754';
      const cleanName = String(fullName || 'ERI Super Administrator').trim().slice(0, 120);

      await dbStore.db
        .prepare(
          `INSERT INTO auth_accounts (
            uid, student_id, full_name, phone_e164, country_code, email, password_hash,
            role, permissions_json, branch_id, branch_scope, curriculum, registration_method,
            phone_verified, email_verified, admission_status, account_status, token_version, password_updated_at, created_at, updated_at
          ) VALUES (?, NULL, ?, ?, '+91', ?, ?, 'admin', '["*"]', 'sobhan', 'all', 'cbse', 'admin_bootstrap', 1, 1, 'Admitted', 'active', 1, ?, ?, ?)`
        )
        .bind(uid, cleanName, PRIMARY_ADMIN_E164, BOOTSTRAP_ADMIN_EMAIL, hash, now, now, now)
        .run();

      await dbStore.writeAuditLog({
        actorUid: uid,
        actorRole: 'admin',
        action: 'SUPER_ADMIN_INITIAL_SETUP',
        targetPath: `admins/${uid}`,
        branchId: 'all',
        details: 'Primary Super Admin (+91 ******5754) created initial Argon2id credentials.',
      });

      const token = await signSessionToken(env, {
        uid,
        role: 'admin',
        branchId: 'sobhan',
        branchScope: 'all',
        tokenVersion: 1,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);
      const acc = (await dbStore.getAccountByUid(uid))!;
      return jsonResponse({ token, csrfToken: cookies.csrfToken, user: sanitizeAccount(acc) }, 201, {
        'Set-Cookie': cookies.headers,
      });
    }

    if (method === 'POST' && path === '/api/auth/admin/login') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'admin_login', 10, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const { phoneNumber, countryCode = '+91', password } = await readJsonBody<{
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      }>(req);

      if (!phoneNumber || !password) {
        return jsonResponse({ error: 'Mobile number and password are required.' }, 400);
      }
      const normalized = normalizePhoneNumber(countryCode, phoneNumber);
      const account = await dbStore.getAccountByPhone(normalized.e164);

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        return jsonResponse(
          {
            error: `Account temporarily locked due to multiple failed attempts. Try again in ${retryAfterSec} seconds.`,
            retryAfterSec,
          },
          429,
          { 'Retry-After': String(retryAfterSec) }
        );
      }

      if (!account || account.role !== 'admin' || !account.password_hash) {
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }
      const valid = await verifyPasswordHash(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        await dbStore.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        await dbStore.writeAuditLog({
          actorUid: account.uid,
          actorRole: 'admin',
          action: 'ADMIN_LOGIN_FAILED',
          targetPath: `admins/${account.uid}`,
          branchId: account.branch_scope,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }
      if (account.account_status === 'suspended') {
        return jsonResponse({ error: 'Administrator account is suspended.' }, 403);
      }

      await dbStore.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPasswordArgon2id(password);
        await dbStore.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = (await dbStore.getAccountByUid(account.uid))!;
      const token = await signSessionToken(env, {
        uid: freshAccount.uid,
        role: 'admin',
        branchId: freshAccount.branch_id,
        branchScope: freshAccount.branch_scope,
        tokenVersion: freshAccount.token_version,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);
      await dbStore.writeAuditLog({
        actorUid: freshAccount.uid,
        actorRole: 'admin',
        action: 'ADMIN_LOGIN_SUCCESS',
        targetPath: `admins/${freshAccount.uid}`,
        branchId: freshAccount.branch_scope,
      });
      return jsonResponse({ token, csrfToken: cookies.csrfToken, user: sanitizeAccount(freshAccount) }, 200, {
        'Set-Cookie': cookies.headers,
      });
    }

    // Legacy OTP authentication & OTP-based recovery routes are permanently disabled (410 Gone)
    if (
      method === 'POST' &&
      (path === '/api/auth/admin/forgot-password' ||
        path === '/api/auth/admin/reset-password' ||
        path === '/api/auth/student/send-otp' ||
        path === '/api/auth/student/verify-otp' ||
        path === '/api/auth/student/forgot-password' ||
        path === '/api/auth/student/reset-password')
    ) {
      return jsonResponse(
        {
          error:
            'OTP authentication and SMS/email OTP recovery are permanently disabled by institute security policy. Use password sign-in or Admin-Assisted Password Recovery (/api/auth/password-reset/request).',
          otpAuthDisabled: true,
        },
        410
      );
    }

    // TEACHER LOGIN (EMAIL OR MOBILE + SELF-CHOSEN ARGON2ID PASSWORD)
    if (method === 'POST' && path === '/api/auth/teacher/login') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'teacher_login', 15, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const { identifier, email, phoneNumber, countryCode = '+91', password } = await readJsonBody<{
        identifier?: string;
        email?: string;
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      }>(req);

      const rawId = String(identifier || email || phoneNumber || '').trim();
      if (!rawId || !password) {
        return jsonResponse({ error: 'Faculty email or mobile number and password are required.' }, 400);
      }

      let account: AuthAccountRow | null = null;
      if (rawId.includes('@')) {
        account = await dbStore.getAccountByEmail(rawId.toLowerCase());
      } else {
        try {
          const normalized = normalizePhoneNumber(countryCode, rawId);
          account = await dbStore.getAccountByPhone(normalized.e164);
        } catch {
          return jsonResponse({ error: 'Invalid faculty credentials.' }, 401);
        }
      }

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        return jsonResponse(
          {
            error: `Account temporarily locked due to multiple failed attempts. Try again in ${retryAfterSec} seconds.`,
            retryAfterSec,
          },
          429,
          { 'Retry-After': String(retryAfterSec) }
        );
      }

      if (!account || account.role !== 'teacher') {
        return jsonResponse({ error: 'Invalid faculty credentials.' }, 401);
      }
      if (!account.password_hash) {
        return jsonResponse(
          {
            error:
              'Password setup pending. Open the one-time onboarding link provided by your administrator to set your password.',
          },
          403
        );
      }

      const valid = await verifyPasswordHash(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        await dbStore.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        await dbStore.writeAuditLog({
          actorUid: account.uid,
          actorRole: 'teacher',
          action: 'TEACHER_LOGIN_FAILED',
          targetPath: `teachers/${account.uid}`,
          branchId: account.branch_id,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return jsonResponse({ error: 'Invalid faculty credentials.' }, 401);
      }

      if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
        return jsonResponse({ error: 'Teacher account is suspended or inactive.' }, 403);
      }

      await dbStore.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPasswordArgon2id(password);
        await dbStore.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = (await dbStore.getAccountByUid(account.uid))!;
      const token = await signSessionToken(env, {
        uid: freshAccount.uid,
        role: 'teacher',
        branchId: freshAccount.branch_id,
        branchScope: freshAccount.branch_scope,
        tokenVersion: freshAccount.token_version,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);
      await dbStore.writeAuditLog({
        actorUid: freshAccount.uid,
        actorRole: 'teacher',
        action: 'TEACHER_LOGIN_SUCCESS',
        targetPath: `teachers/${freshAccount.uid}`,
        branchId: freshAccount.branch_id,
      });

      return jsonResponse({ token, csrfToken: cookies.csrfToken, user: sanitizeAccount(freshAccount) }, 200, {
        'Set-Cookie': cookies.headers,
      });
    }

    // MODULE 2: DIRECT INDIAN STUDENT REGISTRATION & LOGIN (NO OTP)
    if (method === 'POST' && path === '/api/auth/student/register') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'student_register', 8, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const {
        fullName,
        phoneNumber,
        countryCode = '+91',
        email,
        guardianName,
        classId,
        subject,
        branchId,
        academicSession = '2026-27',
        password,
        confirmPassword,
      } = await readJsonBody<{
        fullName?: string;
        phoneNumber?: string;
        countryCode?: string;
        email?: string;
        guardianName?: string;
        classId?: string;
        subject?: string;
        branchId?: string;
        academicSession?: string;
        password?: string;
        confirmPassword?: string;
      }>(req);

      if (!fullName?.trim() || !guardianName?.trim() || !classId?.trim() || !subject?.trim()) {
        return jsonResponse({ error: 'Full name, guardian name, class, and subject/course are required.' }, 400);
      }
      const normalized = normalizePhoneNumber(countryCode, String(phoneNumber || ''));
      if (!password || password !== confirmPassword) {
        return jsonResponse({ error: 'Password and Confirm Password must match.' }, 400);
      }
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return jsonResponse({ error: strength.message }, 400);
      }

      if (await dbStore.getAccountByPhone(normalized.e164)) {
        return jsonResponse(
          { error: 'An account with this mobile number is already registered. Please sign in instead.' },
          409
        );
      }
      if (email?.trim() && (await dbStore.getAccountByEmail(email.trim()))) {
        return jsonResponse({ error: 'This email address is already linked to an existing account.' }, 409);
      }

      const hash = await hashPasswordArgon2id(password);
      const uid = dbStore.generateId('stu_u');
      const studentId = await dbStore.generateStudentId();
      const applicationId = dbStore.generateId('app');
      const assignedBranch = toSafeBranch(branchId);
      const now = dbStore.nowIso();
      const cleanName = fullName.trim().slice(0, 120);
      const cleanEmail = email?.trim() ? email.trim().toLowerCase().slice(0, 160) : null;
      const cleanClass = classId.trim().slice(0, 40);
      const cleanSubject = subject.trim().slice(0, 100);
      const cleanSession = String(academicSession || '2026-27').slice(0, 32);
      const permsJson = JSON.stringify(getDefaultPermissionsForRole('student'));

      await dbStore.db.batch([
        dbStore.db
          .prepare(
            `INSERT INTO auth_accounts (
              uid, student_id, full_name, phone_e164, country_code, email, password_hash,
              role, permissions_json, branch_id, branch_scope, curriculum, class_id, subject, batch_id,
              academic_session, guardian_name, country, registration_method,
              phone_verified, email_verified, admission_status, account_status, token_version, password_updated_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'student', ?, ?, 'none', 'cbse', ?, ?, 'Pending Batch', ?, ?, 'India', 'direct_password', 0, 0, 'Pending Approval', 'active', 1, ?, ?, ?)`
          )
          .bind(
            uid,
            studentId,
            cleanName,
            normalized.e164,
            normalized.countryCode,
            cleanEmail,
            hash,
            permsJson,
            assignedBranch,
            cleanClass,
            cleanSubject,
            cleanSession,
            guardianName.trim().slice(0, 120),
            now,
            now,
            now
          ),
        dbStore.db
          .prepare(
            `INSERT INTO admission_applications (
              application_id, student_id, uid, full_name, phone_e164, country_code, email,
              guardian_name, class_id, subject, branch_id, batch_id, academic_session,
              learning_mode, registration_method, phone_verified, email_verified, admission_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Batch', ?, 'Offline / Hybrid', 'direct_password', 0, 0, 'Pending Approval', ?, ?)`
          )
          .bind(
            applicationId,
            studentId,
            uid,
            cleanName,
            normalized.e164,
            normalized.countryCode,
            cleanEmail,
            guardianName.trim().slice(0, 120),
            cleanClass,
            cleanSubject,
            assignedBranch,
            cleanSession,
            now,
            now
          ),
        dbStore.db
          .prepare(
            `INSERT INTO students (
              student_id, uid, roll_no, full_name, phone_e164, country_code, email, guardian_name,
              class_id, subject, branch_id, batch_id, academic_session, curriculum,
              registration_method, phone_verified, email_verified, admission_status, account_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Batch', ?, 'cbse', 'direct_password', 0, 0, 'Pending Approval', 'active', ?, ?)`
          )
          .bind(
            studentId,
            uid,
            studentId,
            cleanName,
            normalized.e164,
            normalized.countryCode,
            cleanEmail,
            guardianName.trim().slice(0, 120),
            cleanClass,
            cleanSubject,
            assignedBranch,
            cleanSession,
            now,
            now
          ),
      ]);

      const emailStatus = await sendAdminAlertEmail(env, {
        subject: `[ERI] New Indian Student Registration: ${cleanName} (${assignedBranch})`,
        text: `Student: ${cleanName}\nMobile: ${normalized.e164}\nClass: ${cleanClass} (${cleanSubject})\nBranch: ${assignedBranch}\nStatus: Pending Approval`,
      });

      await dbStore.createNotificationIdempotent({
        idempotencyKey: `reg_indian_${normalized.e164}`,
        type: 'indian_registration',
        studentName: cleanName,
        phoneNumber: normalized.e164,
        countryCode: normalized.countryCode,
        email: cleanEmail,
        registrationType: 'Indian Student Password Registration',
        selectedCourse: `${cleanClass} • ${cleanSubject}`,
        branchId: assignedBranch,
        verificationStatus: 'Pending Admin Review',
        admissionStatus: 'Pending Approval',
        applicationId,
        studentId,
        emailAlertStatus: emailStatus,
      });

      await dbStore.writeAuditLog({
        actorUid: uid,
        actorRole: 'student',
        action: 'INDIAN_STUDENT_REGISTERED',
        targetPath: `students/${studentId}`,
        branchId: assignedBranch,
        details: `Direct password registration completed (${cleanClass}).`,
      });

      const token = await signSessionToken(env, {
        uid,
        role: 'student',
        branchId: assignedBranch,
        branchScope: 'none',
        tokenVersion: 1,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);

      const account = (await dbStore.getAccountByUid(uid))!;
      return jsonResponse(
        { token, csrfToken: cookies.csrfToken, studentId, applicationId, user: sanitizeAccount(account) },
        201,
        { 'Set-Cookie': cookies.headers }
      );
    }

    if (method === 'POST' && path === '/api/auth/student/login') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'student_login', 15, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const { phoneNumber, countryCode = '+91', password } = await readJsonBody<{
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      }>(req);

      if (!phoneNumber || !password) {
        return jsonResponse({ error: 'Registered mobile number and password are required.' }, 400);
      }
      const normalized = normalizePhoneNumber(countryCode, phoneNumber);
      const account = await dbStore.getAccountByPhone(normalized.e164);

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        return jsonResponse(
          {
            error: `Too many failed sign-in attempts. Please wait ${retryAfterSec} seconds before retrying.`,
            retryAfterSec,
          },
          429,
          { 'Retry-After': String(retryAfterSec) }
        );
      }

      if (!account || (account.role !== 'student' && account.role !== 'international_student') || !account.password_hash) {
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }

      const valid = await verifyPasswordHash(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        await dbStore.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        await dbStore.writeAuditLog({
          actorUid: account.uid,
          actorRole: account.role,
          action: 'STUDENT_LOGIN_FAILED',
          targetPath: `users/${account.uid}`,
          branchId: account.branch_id,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }

      if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
        return jsonResponse(
          { error: 'Your student account is suspended or inactive. Contact Sobhan/Allalpatti administration.' },
          403
        );
      }
      if (account.admission_status === 'Rejected') {
        return jsonResponse(
          { error: 'Your admission application was marked Rejected. Contact the institute office for review.' },
          403
        );
      }

      await dbStore.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPasswordArgon2id(password);
        await dbStore.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = (await dbStore.getAccountByUid(account.uid))!;
      const token = await signSessionToken(env, {
        uid: freshAccount.uid,
        role: freshAccount.role,
        branchId: freshAccount.branch_id,
        branchScope: 'none',
        tokenVersion: freshAccount.token_version,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);
      await dbStore.writeAuditLog({
        actorUid: freshAccount.uid,
        actorRole: freshAccount.role,
        action: 'STUDENT_LOGIN_MOBILE',
        targetPath: `users/${freshAccount.uid}`,
        branchId: freshAccount.branch_id,
      });

      return jsonResponse({ token, csrfToken: cookies.csrfToken, user: sanitizeAccount(freshAccount) }, 200, {
        'Set-Cookie': cookies.headers,
      });
    }

    // SELF PASSWORD CHANGE & ADMIN-ASSISTED RECOVERY (ZERO PASSWORD VISIBILITY)
    if (method === 'POST' && path === '/api/auth/change-password') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      const limited = await rateLimitOrRespond(req, env, 'change_password', 10, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();

      const { currentPassword, newPassword, confirmPassword } = await readJsonBody<{
        currentPassword?: string;
        newPassword?: string;
        confirmPassword?: string;
      }>(req);

      if (!currentPassword || !newPassword || !confirmPassword) {
        return jsonResponse({ error: 'Current password, new password, and confirmation are required.' }, 400);
      }
      if (newPassword !== confirmPassword) {
        return jsonResponse({ error: 'New password and confirmation must match.' }, 400);
      }
      if (currentPassword === newPassword) {
        return jsonResponse({ error: 'New password must be different from your current password.' }, 400);
      }
      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        return jsonResponse({ error: strength.message }, 400);
      }

      const account = await dbStore.getAccountByUid(auth.ctx.uid);
      if (!account || !account.password_hash) {
        return jsonResponse(
          { error: 'This account uses Google Sign-In or has not created a local password yet.' },
          400
        );
      }

      const matches = await verifyPasswordHash(currentPassword, account.password_hash);
      if (!matches) {
        await dbStore.writeAuditLog({
          actorUid: account.uid,
          actorRole: account.role,
          action: 'PASSWORD_CHANGE_FAILED',
          targetPath: `users/${account.uid}`,
          branchId: account.branch_id,
          details: 'Current password verification failed.',
        });
        return jsonResponse({ error: 'Current password is incorrect.' }, 401);
      }

      const newHash = await hashPasswordArgon2id(newPassword);
      const now = dbStore.nowIso();
      const nextVersion = account.token_version + 1;
      await dbStore.db
        .prepare(
          `UPDATE auth_accounts
           SET password_hash = ?, password_updated_at = ?, failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL, token_version = ?, updated_at = ?
           WHERE uid = ?`
        )
        .bind(newHash, now, nextVersion, now, account.uid)
        .run();

      const newToken = await signSessionToken(env, {
        uid: account.uid,
        role: account.role,
        branchId: account.branch_id,
        branchScope: account.branch_scope,
        tokenVersion: nextVersion,
      });
      const cookies = buildSessionCookieHeaders(req, env, newToken);

      await dbStore.writeAuditLog({
        actorUid: account.uid,
        actorRole: account.role,
        action: 'PASSWORD_CHANGED',
        targetPath: `users/${account.uid}`,
        branchId: account.branch_id,
        details: 'Password changed by owner; prior sessions revoked.',
      });

      const updatedAcc = (await dbStore.getAccountByUid(account.uid))!;
      return jsonResponse(
        {
          updated: true,
          sessionsRevoked: true,
          token: newToken,
          csrfToken: cookies.csrfToken,
          user: sanitizeAccount(updatedAcc),
        },
        200,
        { 'Set-Cookie': cookies.headers }
      );
    }

    if (method === 'POST' && path === '/api/auth/password-reset/request') {
      const limited = await rateLimitOrRespond(req, env, 'pwr_request', 5, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();

      const { identifier, countryCode = '+91', note = '' } = await readJsonBody<{
        identifier?: string;
        countryCode?: string;
        note?: string;
      }>(req);

      const raw = String(identifier || '').trim();
      if (!raw || raw.length < 3) {
        return jsonResponse({ error: 'Enter your registered mobile number, email address, or Student ID.' }, 400);
      }

      let target: AuthAccountRow | null = null;
      if (raw.includes('@')) {
        target = await dbStore.getAccountByEmail(raw.toLowerCase());
      } else if (/^ERI-/i.test(raw)) {
        target = await dbStore.db
          .prepare('SELECT * FROM auth_accounts WHERE LOWER(student_id) = LOWER(?)')
          .bind(raw)
          .first<AuthAccountRow>();
      } else {
        try {
          const normalized = normalizePhoneNumber(countryCode, raw);
          target = await dbStore.getAccountByPhone(normalized.e164);
        } catch {
          target = null;
        }
      }

      if (
        target &&
        target.role !== 'admin' &&
        target.account_status === 'active' &&
        target.admission_status !== 'Inactive' &&
        target.admission_status !== 'Rejected'
      ) {
        const cleanNote = String(note || '').trim().slice(0, 300) || null;
        const resetReq = await dbStore.createPasswordResetRequest({
          targetUid: target.uid,
          requestedRole: target.role,
          identifierSubmitted: raw.slice(0, 160),
          verificationNote: cleanNote,
          status: 'pending',
        });

        await sendAdminAlertEmail(env, {
          subject: `[ERI] Password Recovery Approval Requested: ${target.full_name}`,
          text: `User: ${target.full_name} (${target.role})\nBranch: ${target.branch_id}\nRequest ID: ${resetReq.request_id}\nVerify identity in the Admin Dashboard before issuing a single-use setup link.`,
        });

        await dbStore.createNotificationIdempotent({
          idempotencyKey: `pwr_${resetReq.request_id}`,
          type: 'password_reset_request',
          studentName: target.full_name,
          phoneNumber: target.phone_e164,
          countryCode: target.country_code,
          email: target.email,
          registrationType: target.role === 'teacher' ? 'Faculty Password Reset' : 'Student Password Reset',
          selectedCourse: target.class_id ? `${target.class_id} • Identity Check` : 'Account Recovery Request',
          branchId: target.branch_id,
          verificationStatus: 'Pending Admin Verification',
          admissionStatus: target.admission_status,
          studentId: target.student_id,
        });

        await dbStore.writeAuditLog({
          actorUid: target.uid,
          actorRole: target.role,
          action: 'PASSWORD_RESET_REQUESTED',
          targetPath: `passwordResetRequests/${resetReq.request_id}`,
          branchId: target.branch_id,
          details: 'Admin verification requested for password recovery.',
        });
      }

      // Strictly non-enumerating 200 response
      return jsonResponse({
        submitted: true,
        message:
          'If this account is eligible for portal recovery, your request has been sent to the institute administrator for identity verification.',
      });
    }

    if (method === 'POST' && path === '/api/auth/password-reset/complete') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'pwr_complete', 10, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();

      const { resetToken, newPassword, confirmPassword } = await readJsonBody<{
        resetToken?: string;
        newPassword?: string;
        confirmPassword?: string;
      }>(req);

      if (!resetToken?.trim()) {
        return jsonResponse({ error: 'A single-use approval token is required.' }, 400);
      }
      if (!newPassword || newPassword !== confirmPassword) {
        return jsonResponse({ error: 'New password and confirmation must match.' }, 400);
      }
      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        return jsonResponse({ error: strength.message }, 400);
      }

      const tokenHash = await sha256Hex(resetToken.trim());
      const resetReq = await dbStore.getPasswordResetRequestByTokenHash(tokenHash);
      if (!resetReq || !resetReq.token_expires_at || Date.now() > resetReq.token_expires_at) {
        return jsonResponse(
          { error: 'Recovery link or token is invalid, expired, or has already been used.' },
          400
        );
      }

      const account = await dbStore.getAccountByUid(resetReq.target_uid);
      if (
        !account ||
        account.role === 'admin' ||
        account.account_status === 'suspended' ||
        account.admission_status === 'Inactive' ||
        account.admission_status === 'Rejected'
      ) {
        return jsonResponse({ error: 'This account is not eligible for token-based password reset.' }, 403);
      }

      const newHash = await hashPasswordArgon2id(newPassword);
      const now = dbStore.nowIso();

      await dbStore.db.batch([
        dbStore.db
          .prepare(
            `UPDATE auth_accounts
             SET password_hash = ?, password_updated_at = ?, failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL, token_version = token_version + 1, updated_at = ?
             WHERE uid = ?`
          )
          .bind(newHash, now, now, account.uid),
        dbStore.db
          .prepare(
            `UPDATE password_reset_requests
             SET status = 'completed', token_hash = NULL, token_expires_at = NULL, consumed_at = ?, updated_at = ?
             WHERE request_id = ?`
          )
          .bind(now, now, resetReq.request_id),
      ]);

      await dbStore.writeAuditLog({
        actorUid: account.uid,
        actorRole: account.role,
        action: 'PASSWORD_RESET_COMPLETED',
        targetPath: `users/${account.uid}`,
        branchId: account.branch_id,
        details: `Completed reset request ${resetReq.request_id}; prior sessions revoked.`,
      });

      return jsonResponse(
        {
          reset: true,
          sessionsRevoked: true,
          role: account.role,
          message: 'Your new password has been saved securely and all prior sessions were revoked. You can now sign in.',
        },
        200,
        { 'Set-Cookie': buildClearCookieHeaders(req) }
      );
    }

    // INTERNATIONAL STUDENT AUTH (NO OTP)
    if (method === 'POST' && path === '/api/auth/international/register') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'intl_register', 8, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const {
        method: regMethodInput,
        fullName,
        email,
        country = 'United Arab Emirates',
        countryCode = '+971',
        phoneNumber,
        classId,
        subject,
        learningMode = 'Live Interactive Online',
        password,
        confirmPassword,
        firebaseEmailIdToken,
      } = await readJsonBody<{
        method?: 'email' | 'international_mobile';
        fullName?: string;
        email?: string;
        country?: string;
        countryCode?: string;
        phoneNumber?: string;
        classId?: string;
        subject?: string;
        learningMode?: string;
        password?: string;
        confirmPassword?: string;
        firebaseEmailIdToken?: string;
      }>(req);

      if (!fullName?.trim() || !classId?.trim() || !subject?.trim()) {
        return jsonResponse({ error: 'Full name, course/class, and subject are required.' }, 400);
      }
      if (!password || password !== confirmPassword) {
        return jsonResponse({ error: 'Password and Confirm Password must match.' }, 400);
      }
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return jsonResponse({ error: strength.message }, 400);
      }

      let normalizedPhone: { e164: string; countryCode: string } | null = null;
      if (phoneNumber?.trim()) {
        const resPhone = normalizePhoneNumber(countryCode, phoneNumber);
        normalizedPhone = { e164: resPhone.e164, countryCode: resPhone.countryCode };
      }

      const cleanEmail: string | null = email?.trim() ? email.trim().toLowerCase() : null;
      let uid = '';
      const phoneVerified = 0;
      let emailVerified = 0;
      const regMethod = regMethodInput === 'international_mobile' ? 'international_mobile' : 'international_email';

      if (regMethod === 'international_email') {
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return jsonResponse({ error: 'A valid email address is required.' }, 400);
        }
        if (await dbStore.getAccountByEmail(cleanEmail)) {
          return jsonResponse({ error: 'This email address is already registered.' }, 409);
        }
        if (normalizedPhone && (await dbStore.getAccountByPhone(normalizedPhone.e164))) {
          return jsonResponse({ error: 'This mobile number is already registered.' }, 409);
        }
        if (firebaseEmailIdToken) {
          const projectId = env.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;
          const decoded = await verifyFirebaseIdToken(firebaseEmailIdToken, projectId);
          if (decoded.email?.toLowerCase() !== cleanEmail) {
            return jsonResponse({ error: 'Authenticated Firebase email does not match form email.' }, 400);
          }
          uid = decoded.uid;
          emailVerified = decoded.email_verified ? 1 : 0;
        } else {
          uid = dbStore.generateId('intl_u');
        }
      } else {
        if (!normalizedPhone) {
          return jsonResponse({ error: 'International mobile number and country code are required.' }, 400);
        }
        if (await dbStore.getAccountByPhone(normalizedPhone.e164)) {
          return jsonResponse({ error: 'This mobile number is already registered.' }, 409);
        }
        if (cleanEmail && (await dbStore.getAccountByEmail(cleanEmail))) {
          return jsonResponse({ error: 'This email address is already registered.' }, 409);
        }
        uid = dbStore.generateId('intl_m');
      }

      const hash = await hashPasswordArgon2id(password);
      const studentId = await dbStore.generateStudentId();
      const applicationId = dbStore.generateId('app');
      const now = dbStore.nowIso();
      const cleanName = fullName.trim().slice(0, 120);
      const cleanClass = classId.trim().slice(0, 40);
      const cleanSubject = subject.trim().slice(0, 100);
      const curriculum = cleanClass.toLowerCase().includes('a-level') ? 'a_level' : 'igcse';
      const permsJson = JSON.stringify(getDefaultPermissionsForRole('international_student'));

      await dbStore.db.batch([
        dbStore.db
          .prepare(
            `INSERT INTO auth_accounts (
              uid, student_id, full_name, phone_e164, country_code, email, password_hash,
              role, permissions_json, branch_id, branch_scope, curriculum, class_id, subject, batch_id,
              academic_session, learning_mode, country, registration_method,
              phone_verified, email_verified, admission_status, account_status, token_version, password_updated_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'international_student', ?, 'online-global', 'none', ?, ?, ?, 'IGCSE-Global', '2026-27', ?, ?, ?, ?, ?, 'Pending Approval', 'active', 1, ?, ?, ?)`
          )
          .bind(
            uid,
            studentId,
            cleanName,
            normalizedPhone?.e164 ?? null,
            normalizedPhone?.countryCode ?? countryCode,
            cleanEmail,
            hash,
            permsJson,
            curriculum,
            cleanClass,
            cleanSubject,
            learningMode.slice(0, 80),
            country.slice(0, 80),
            regMethod,
            phoneVerified,
            emailVerified,
            now,
            now,
            now
          ),
        dbStore.db
          .prepare(
            `INSERT INTO admission_applications (
              application_id, student_id, uid, full_name, phone_e164, country_code, email,
              class_id, subject, branch_id, batch_id, academic_session, learning_mode,
              registration_method, phone_verified, email_verified, admission_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'online-global', 'IGCSE-Global', '2026-27', ?, ?, ?, ?, 'Pending Approval', ?, ?)`
          )
          .bind(
            applicationId,
            studentId,
            uid,
            cleanName,
            normalizedPhone?.e164 ?? null,
            normalizedPhone?.countryCode ?? countryCode,
            cleanEmail,
            cleanClass,
            cleanSubject,
            learningMode.slice(0, 80),
            regMethod,
            phoneVerified,
            emailVerified,
            now,
            now
          ),
        dbStore.db
          .prepare(
            `INSERT INTO students (
              student_id, uid, roll_no, full_name, phone_e164, country_code, email,
              class_id, subject, branch_id, batch_id, academic_session, curriculum,
              registration_method, phone_verified, email_verified, admission_status, account_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'online-global', 'IGCSE-Global', '2026-27', ?, ?, ?, ?, 'Pending Approval', 'active', ?, ?)`
          )
          .bind(
            studentId,
            uid,
            studentId,
            cleanName,
            normalizedPhone?.e164 ?? null,
            normalizedPhone?.countryCode ?? countryCode,
            cleanEmail,
            cleanClass,
            cleanSubject,
            curriculum,
            regMethod,
            phoneVerified,
            emailVerified,
            now,
            now
          ),
      ]);

      const idempKey =
        regMethod === 'international_email'
          ? `reg_intl_email_${cleanEmail}`
          : `reg_intl_phone_${normalizedPhone?.e164}`;
      const emailAlertStatus = await sendAdminAlertEmail(env, {
        subject: `[ERI] New International Student Registration: ${cleanName} (${country})`,
        text: `Student: ${cleanName}\nCountry: ${country}\nCourse: ${cleanClass} • ${cleanSubject}\nMethod: ${regMethod}\nBranch: online-global`,
      });

      await dbStore.createNotificationIdempotent({
        idempotencyKey: idempKey,
        type: 'international_registration',
        studentName: cleanName,
        phoneNumber: normalizedPhone?.e164 ?? null,
        countryCode: normalizedPhone?.countryCode ?? countryCode,
        email: cleanEmail,
        registrationType:
          regMethod === 'international_email' ? 'International Email Registration' : 'International Password Registration',
        selectedCourse: `${cleanClass} • ${cleanSubject}`,
        branchId: 'online-global',
        verificationStatus: emailVerified ? 'Email Verified' : 'Pending Admin Review',
        admissionStatus: 'Pending Approval',
        applicationId,
        studentId,
        emailAlertStatus,
      });

      await dbStore.writeAuditLog({
        actorUid: uid,
        actorRole: 'international_student',
        action: 'INTERNATIONAL_STUDENT_REGISTERED',
        targetPath: `students/${studentId}`,
        branchId: 'online-global',
        details: `${regMethod} registration (${country})`,
      });

      const token = await signSessionToken(env, {
        uid,
        role: 'international_student',
        branchId: 'online-global',
        branchScope: 'none',
        tokenVersion: 1,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);

      const account = (await dbStore.getAccountByUid(uid))!;
      return jsonResponse(
        { token, csrfToken: cookies.csrfToken, studentId, applicationId, user: sanitizeAccount(account) },
        201,
        { 'Set-Cookie': cookies.headers }
      );
    }

    if (method === 'POST' && path === '/api/auth/international/login') {
      const httpsErr = ensureHttpsForPasswordAuth(req);
      if (httpsErr) return httpsErr;
      const limited = await rateLimitOrRespond(req, env, 'intl_login', 15, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const { email, phoneNumber, countryCode = '+971', password } = await readJsonBody<{
        email?: string;
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      }>(req);

      if (!password) {
        return jsonResponse({ error: 'Password is required.' }, 400);
      }
      let account: AuthAccountRow | null = null;
      if (email?.trim()) {
        account = await dbStore.getAccountByEmail(email.trim());
      } else if (phoneNumber?.trim()) {
        const normalized = normalizePhoneNumber(countryCode, phoneNumber);
        account = await dbStore.getAccountByPhone(normalized.e164);
      } else {
        return jsonResponse({ error: 'Enter your registered email or international mobile number.' }, 400);
      }

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        return jsonResponse(
          {
            error: `Too many failed sign-in attempts. Please wait ${retryAfterSec} seconds before retrying.`,
            retryAfterSec,
          },
          429,
          { 'Retry-After': String(retryAfterSec) }
        );
      }

      if (!account || account.role !== 'international_student' || !account.password_hash) {
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }
      const valid = await verifyPasswordHash(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        await dbStore.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        await dbStore.writeAuditLog({
          actorUid: account.uid,
          actorRole: account.role,
          action: 'INTERNATIONAL_LOGIN_FAILED',
          targetPath: `users/${account.uid}`,
          branchId: account.branch_id,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }

      if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
        return jsonResponse({ error: 'Account is suspended or inactive.' }, 403);
      }
      if (account.admission_status === 'Rejected') {
        return jsonResponse(
          { error: 'Your admission application was marked Rejected. Contact the institute office for review.' },
          403
        );
      }

      await dbStore.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPasswordArgon2id(password);
        await dbStore.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = (await dbStore.getAccountByUid(account.uid))!;
      const token = await signSessionToken(env, {
        uid: freshAccount.uid,
        role: freshAccount.role,
        branchId: freshAccount.branch_id,
        branchScope: 'none',
        tokenVersion: freshAccount.token_version,
      });
      const cookies = buildSessionCookieHeaders(req, env, token);
      return jsonResponse({ token, csrfToken: cookies.csrfToken, user: sanitizeAccount(freshAccount) }, 200, {
        'Set-Cookie': cookies.headers,
      });
    }

    // =========================================================================
    // STUDENT SELF PROFILE & LEARNING ACCESS
    // =========================================================================

    if (method === 'GET' && path === '/api/student/me') {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const acc = await dbStore.getAccountByUid(auth.ctx.uid);
      const studentRow = await dbStore.db.prepare('SELECT * FROM students WHERE uid = ?').bind(auth.ctx.uid).first();
      return jsonResponse({
        profile: acc ? sanitizeAccount(acc) : null,
        studentRecord: studentRow || null,
      });
    }

    if (method === 'GET' && path === '/api/student/learning-access') {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const acc = await dbStore.getAccountByUid(auth.ctx.uid);
      const active =
        auth.ctx.accountStatus === 'active' &&
        auth.ctx.admissionStatus !== 'Inactive' &&
        auth.ctx.admissionStatus !== 'Rejected';
      return jsonResponse({
        authorized: active,
        uid: auth.ctx.uid,
        role: auth.ctx.role,
        branchId: auth.ctx.branchId,
        curriculum: acc?.curriculum || 'cbse',
        admissionStatus: auth.ctx.admissionStatus,
        unlockedModules: active
          ? [
              { id: 'videos', label: 'Video Lectures', route: 'videos' },
              { id: 'library', label: 'Study Notes', route: 'library' },
              { id: 'exam', label: 'Online Tests', route: 'exam' },
              {
                id: 'student',
                label: 'My Progress',
                route: auth.ctx.role === 'international_student' ? 'international' : 'student',
              },
            ]
          : [],
      });
    }

    // =========================================================================
    // PUBLIC HOMEPAGE CMS DATA, SAMPLE TEST & ENQUIRIES
    // =========================================================================

    if (method === 'GET' && path === '/api/public/site-data') {
      const dbStore = await requireDb();
      return jsonResponse(await dbStore.getPublicSiteData());
    }

    if (method === 'POST' && path === '/api/public/sample-test/submit') {
      const limited = await rateLimitOrRespond(req, env, 'public_sample_test', 30, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const { studentName = 'Guest Scholar', classLevel = 'Class 10', answers } = await readJsonBody<{
        studentName?: string;
        classLevel?: string;
        answers?: Record<string, number>;
      }>(req);

      if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
        return jsonResponse({ error: 'Answers map is required to grade the sample test.' }, 400);
      }
      const questions = await dbStore.getSampleTestQuestionsWithAnswers();
      if (questions.length === 0) {
        return jsonResponse({ error: 'Sample test bank is temporarily empty.' }, 503);
      }

      let score = 0;
      const results = questions.map((q) => {
        const rawSel = answers[q.id];
        const selectedIdx = typeof rawSel === 'number' && Number.isInteger(rawSel) ? rawSel : -1;
        const isCorrect = selectedIdx === q.correct_idx;
        if (isCorrect) score += 1;
        return {
          id: q.id,
          subject: q.subject,
          prompt: q.prompt,
          options: JSON.parse(q.options_json || '[]') as string[],
          selectedIdx,
          correctIdx: q.correct_idx,
          isCorrect,
          explanation: q.explanation,
        };
      });

      const maxScore = questions.length;
      const percentage = Math.round((score / maxScore) * 100);
      const attemptId = dbStore.generateId('st_attempt');
      const now = dbStore.nowIso();

      await dbStore.db
        .prepare(
          `INSERT INTO sample_test_attempts (
            attempt_id, student_name, class_level, score, max_score, percentage, answers_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          attemptId,
          String(studentName || 'Guest Scholar').trim().slice(0, 100) || 'Guest Scholar',
          String(classLevel || 'Class 10').trim().slice(0, 40),
          score,
          maxScore,
          percentage,
          JSON.stringify(answers),
          now
        )
        .run();

      return jsonResponse({ attemptId, score, maxScore, percentage, submittedAt: now, results }, 201);
    }

    if (method === 'POST' && path === '/api/enquiries') {
      const limited = await rateLimitOrRespond(req, env, 'public_enquiries', 10, 15 * 60 * 1000);
      if (limited) return limited;
      const dbStore = await requireDb();
      const {
        studentName,
        phone,
        countryCode = '+91',
        email,
        program,
        board,
        message,
        branchName,
        studyMode = 'Offline Classroom',
        idempotencyKey,
      } = await readJsonBody<{
        studentName?: string;
        phone?: string;
        countryCode?: string;
        email?: string;
        program?: string;
        board?: string;
        message?: string;
        branchName?: string;
        studyMode?: 'Offline Classroom' | 'Online / International';
        idempotencyKey?: string;
      }>(req);

      if (!studentName?.trim() || !phone?.trim() || phone.trim().length < 6) {
        return jsonResponse({ error: 'Student name and valid contact number are required.' }, 400);
      }

      let e164Phone: string | null = null;
      try {
        e164Phone = normalizePhoneNumber(countryCode, phone).e164;
      } catch {
        e164Phone = phone.trim().slice(0, 32);
      }

      const branchId = toSafeBranch(branchName);
      const cleanName = studentName.trim().slice(0, 120);
      const cleanProgram = String(program || 'Classes 4–10 Foundation Program').slice(0, 120);
      const cleanBoard = board?.trim() ? board.trim().slice(0, 40) : null;
      const cleanMessage = message?.trim() ? message.trim().slice(0, 600) : null;
      const cleanBranchName = String(branchName || 'Sobhan Branch').slice(0, 120);
      const cleanEmail = email?.trim() ? email.trim().toLowerCase().slice(0, 160) : null;
      const derivedKey =
        idempotencyKey?.trim() ||
        `enq_${cleanName.toLowerCase()}_${(e164Phone || phone).replace(/[^\d+]/g, '')}_${branchId}_${cleanProgram.toLowerCase().slice(0, 24)}`;

      const existing = await dbStore.db
        .prepare('SELECT * FROM public_enquiries WHERE idempotency_key = ?')
        .bind(derivedKey)
        .first<{ enquiry_id: string }>();

      if (existing) {
        return jsonResponse({ enquiryId: existing.enquiry_id, deduplicated: true, admissionStatus: 'New Enquiry' }, 200);
      }

      const enquiryId = dbStore.generateId('enq');
      const applicationId = dbStore.generateId('app');
      const now = dbStore.nowIso();

      await dbStore.db.batch([
        dbStore.db
          .prepare(
            `INSERT INTO public_enquiries (
              enquiry_id, idempotency_key, student_name, phone_e164, phone_raw, country_code,
              email, program, board, message, branch_name, branch_id, study_mode, admission_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New Enquiry', ?)`
          )
          .bind(
            enquiryId,
            derivedKey,
            cleanName,
            e164Phone,
            phone.trim().slice(0, 32),
            countryCode,
            cleanEmail,
            cleanProgram,
            cleanBoard,
            cleanMessage,
            cleanBranchName,
            branchId,
            studyMode === 'Online / International' ? 'Online / International' : 'Offline Classroom',
            now
          ),
        dbStore.db
          .prepare(
            `INSERT INTO admission_applications (
              application_id, student_id, uid, full_name, phone_e164, country_code, email,
              class_id, subject, board, message, branch_id, academic_session, learning_mode, registration_method,
              phone_verified, email_verified, admission_status, notes, created_at, updated_at
            ) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-27', ?, 'public_enquiry', 0, 0, 'New Enquiry', ?, ?, ?)`
          )
          .bind(
            applicationId,
            cleanName,
            e164Phone,
            countryCode,
            cleanEmail,
            cleanProgram,
            cleanBoard ? `${cleanProgram} (${cleanBoard})` : cleanProgram,
            cleanBoard,
            cleanMessage,
            branchId,
            studyMode,
            cleanMessage,
            now,
            now
          ),
      ]);

      const emailAlertStatus = await sendAdminAlertEmail(env, {
        subject: `[ERI] New Admission Enquiry: ${cleanName} (${cleanBranchName})`,
        text: `Enquiry from ${cleanName}\nPhone: ${e164Phone}\nProgram: ${cleanProgram}${
          cleanBoard ? `\nBoard: ${cleanBoard}` : ''
        }\nBranch: ${cleanBranchName}\nStudy Mode: ${studyMode}${
          cleanMessage ? `\nMessage: ${cleanMessage}` : ''
        }\nStatus: New Enquiry`,
      });

      const notif = await dbStore.createNotificationIdempotent({
        idempotencyKey: `notif_${derivedKey}`,
        type: 'new_enquiry',
        studentName: cleanName,
        phoneNumber: e164Phone,
        countryCode,
        email: cleanEmail,
        registrationType: 'Public Website Enquiry',
        selectedCourse: cleanBoard ? `${cleanProgram} • ${cleanBoard}` : cleanProgram,
        branchId,
        verificationStatus: 'Enquiry Only (Unverified)',
        admissionStatus: 'New Enquiry',
        applicationId,
        emailAlertStatus,
      });

      return jsonResponse(
        {
          enquiryId,
          applicationId,
          notificationId: notif.notification.notification_id,
          admissionStatus: 'New Enquiry',
        },
        201
      );
    }

    // =========================================================================
    // ADMIN NOTIFICATIONS, ADMISSIONS, STUDENTS & AUDIT LOGS
    // =========================================================================

    if (method === 'GET' && path === '/api/admin/notifications') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const scope = auth.ctx.branchScope === 'none' ? 'all' : auth.ctx.branchScope;
      const notifications = await dbStore.listNotifications(scope);
      const admissions = (await dbStore.listAdmissions(scope)) as Array<{ admission_status: AdmissionStatusValue }>;
      const unreadCount = notifications.filter((n) => !n.read).length;
      const newEnquiriesCount = admissions.filter((a) => a.admission_status === 'New Enquiry').length;
      const newRegistrationsCount = admissions.filter(
        (a) =>
          a.admission_status === 'OTP Verified' ||
          a.admission_status === 'Registration Completed' ||
          a.admission_status === 'Pending Approval'
      ).length;
      const pendingApprovalsCount = admissions.filter(
        (a) =>
          a.admission_status === 'New Enquiry' ||
          a.admission_status === 'OTP Verified' ||
          a.admission_status === 'Registration Completed' ||
          a.admission_status === 'Pending Approval'
      ).length;

      return jsonResponse({
        notifications,
        counts: { unreadCount, newEnquiriesCount, newRegistrationsCount, pendingApprovalsCount },
      });
    }

    const notifReadMatch = path.match(/^\/api\/admin\/notifications\/([^/]+)\/read$/);
    if (method === 'PATCH' && notifReadMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(notifReadMatch[1]);
      const body = await readJsonBody<{ read?: boolean }>(req);
      const readFlag = body.read === false ? 0 : 1;
      const existing = await dbStore.db
        .prepare('SELECT branch_id FROM notifications WHERE notification_id = ?')
        .bind(id)
        .first<{ branch_id: ServerBranchId }>();
      if (!existing) {
        return jsonResponse({ error: 'Notification not found.' }, 404);
      }
      const scope = auth.ctx.branchScope;
      if (scope !== 'all' && scope !== 'none' && existing.branch_id !== scope) {
        return jsonResponse({ error: 'Cross-branch notification access denied.' }, 403);
      }
      await dbStore.db
        .prepare('UPDATE notifications SET read = ?, updated_at = ? WHERE notification_id = ?')
        .bind(readFlag, dbStore.nowIso(), id)
        .run();
      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: readFlag ? 'NOTIFICATION_MARKED_READ' : 'NOTIFICATION_MARKED_UNREAD',
        targetPath: `notifications/${id}`,
        branchId: existing.branch_id,
      });
      return jsonResponse({ updated: true, read: Boolean(readFlag) });
    }

    if (method === 'GET' && path === '/api/admin/admissions') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const scope = auth.ctx.branchScope === 'none' ? 'all' : auth.ctx.branchScope;
      const statusFilter = url.searchParams.get('status') || undefined;
      return jsonResponse({ applications: await dbStore.listAdmissions(scope, statusFilter) });
    }

    const admActionMatch = path.match(/^\/api\/admin\/admissions\/([^/]+)\/(approve|convert|reject)$/);
    if (method === 'POST' && admActionMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(admActionMatch[1]);
      const action = admActionMatch[2];

      if (action === 'reject') {
        const body = await readJsonBody<{ reason?: string }>(req);
        const reason = String(body.reason || 'Rejected by administrator').slice(0, 300);
        const appRow = await dbStore.db
          .prepare('SELECT application_id, uid, student_id, branch_id FROM admission_applications WHERE application_id = ?')
          .bind(id)
          .first<{ application_id: string; uid: string | null; student_id: string | null; branch_id: ServerBranchId }>();
        if (!appRow) {
          return jsonResponse({ error: 'Admission application not found.' }, 404);
        }
        const scope = auth.ctx.branchScope;
        if (scope !== 'all' && scope !== 'none' && appRow.branch_id !== scope) {
          return jsonResponse({ error: 'Cross-branch admission access denied.' }, 403);
        }
        const now = dbStore.nowIso();
        const stmts = [
          dbStore.db
            .prepare(
              `UPDATE admission_applications SET admission_status = 'Rejected', notes = ?, updated_at = ? WHERE application_id = ?`
            )
            .bind(reason, now, id),
          dbStore.db
            .prepare(`UPDATE notifications SET admission_status = 'Rejected', read = 1, updated_at = ? WHERE application_id = ?`)
            .bind(now, id),
        ];
        if (appRow.uid) {
          stmts.push(
            dbStore.db
              .prepare(`UPDATE auth_accounts SET admission_status = 'Rejected', updated_at = ? WHERE uid = ?`)
              .bind(now, appRow.uid)
          );
        }
        if (appRow.student_id) {
          stmts.push(
            dbStore.db
              .prepare(`UPDATE students SET admission_status = 'Rejected', updated_at = ? WHERE student_id = ?`)
              .bind(now, appRow.student_id)
          );
        }
        await dbStore.db.batch(stmts);
        await dbStore.writeAuditLog({
          actorUid: auth.ctx.uid,
          actorRole: auth.ctx.role,
          action: 'ADMISSION_REJECTED',
          targetPath: `admissionApplications/${id}`,
          branchId: appRow.branch_id,
          details: reason,
        });
        return jsonResponse({ rejected: true, admissionStatus: 'Rejected' });
      }

      const body = await readJsonBody<{
        branchId?: string;
        classId?: string;
        batchId?: string;
        academicSession?: string;
      }>(req);

      const appRow = await dbStore.db
        .prepare('SELECT * FROM admission_applications WHERE application_id = ?')
        .bind(id)
        .first<{
          application_id: string;
          student_id: string | null;
          uid: string | null;
          full_name: string;
          phone_e164: string | null;
          country_code: string | null;
          email: string | null;
          guardian_name: string | null;
          class_id: string | null;
          subject: string | null;
          branch_id: ServerBranchId;
          batch_id: string | null;
          academic_session: string | null;
          registration_method: string;
          phone_verified: number;
          email_verified: number;
        }>();
      if (!appRow) {
        return jsonResponse({ error: 'Admission application not found.' }, 404);
      }
      const scope = auth.ctx.branchScope;
      if (scope !== 'all' && scope !== 'none' && appRow.branch_id !== scope) {
        return jsonResponse({ error: 'Cross-branch admission modification denied.' }, 403);
      }

      const nextBranch = body.branchId ? toSafeBranch(body.branchId) : appRow.branch_id;
      const nextClass = String(body.classId || appRow.class_id || 'Class 12').slice(0, 40);
      const nextBatch = String(body.batchId || appRow.batch_id || 'Bio-A').slice(0, 64);
      const nextSession = String(body.academicSession || appRow.academic_session || '2026-27').slice(0, 32);
      const studentId = appRow.student_id || (await dbStore.generateStudentId());
      const now = dbStore.nowIso();

      const existingStu = await dbStore.db
        .prepare('SELECT student_id FROM students WHERE student_id = ?')
        .bind(studentId)
        .first<{ student_id: string }>();

      const stmts = [
        dbStore.db
          .prepare(
            `UPDATE admission_applications
             SET student_id = ?, branch_id = ?, class_id = ?, batch_id = ?, academic_session = ?,
                 admission_status = 'Admitted', updated_at = ?
             WHERE application_id = ?`
          )
          .bind(studentId, nextBranch, nextClass, nextBatch, nextSession, now, id),
        dbStore.db
          .prepare(
            `UPDATE notifications
             SET admission_status = 'Admitted', student_id = ?, read = 1, updated_at = ?
             WHERE application_id = ?`
          )
          .bind(studentId, now, id),
      ];

      if (appRow.uid) {
        stmts.push(
          dbStore.db
            .prepare(
              `UPDATE auth_accounts
               SET student_id = ?, branch_id = ?, class_id = ?, batch_id = ?, academic_session = ?,
                   admission_status = 'Admitted', updated_at = ?
               WHERE uid = ?`
            )
            .bind(studentId, nextBranch, nextClass, nextBatch, nextSession, now, appRow.uid)
        );
      }
      if (existingStu) {
        stmts.push(
          dbStore.db
            .prepare(
              `UPDATE students
               SET branch_id = ?, class_id = ?, batch_id = ?, academic_session = ?,
                   admission_status = 'Admitted', account_status = 'active', updated_at = ?
               WHERE student_id = ?`
            )
            .bind(nextBranch, nextClass, nextBatch, nextSession, now, studentId)
        );
      } else {
        stmts.push(
          dbStore.db
            .prepare(
              `INSERT INTO students (
                student_id, uid, roll_no, full_name, phone_e164, country_code, email, guardian_name,
                class_id, subject, branch_id, batch_id, academic_session, curriculum,
                registration_method, phone_verified, email_verified, admission_status, account_status, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Admitted', 'active', ?, ?)`
            )
            .bind(
              studentId,
              appRow.uid,
              studentId,
              appRow.full_name,
              appRow.phone_e164,
              appRow.country_code,
              appRow.email,
              appRow.guardian_name || 'Parent / Guardian',
              nextClass,
              appRow.subject || 'Science',
              nextBranch,
              nextBatch,
              nextSession,
              nextBranch === 'online-global' ? 'igcse' : 'cbse',
              appRow.registration_method,
              appRow.phone_verified,
              appRow.email_verified,
              now,
              now
            )
        );
      }
      await dbStore.db.batch(stmts);
      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'ADMISSION_APPROVED',
        targetPath: `admissionApplications/${id}`,
        branchId: nextBranch,
        details: `Approved student ${studentId} into ${nextBranch} (${nextClass} / ${nextBatch}).`,
      });
      return jsonResponse({
        approved: true,
        applicationId: id,
        studentId,
        admissionStatus: 'Admitted',
        branchId: nextBranch,
        classId: nextClass,
        batchId: nextBatch,
        academicSession: nextSession,
      });
    }

    if (method === 'GET' && path === '/api/admin/students') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const scope = auth.ctx.branchScope === 'none' ? 'all' : auth.ctx.branchScope;
      return jsonResponse({ students: await dbStore.listStudents(scope) });
    }

    const stuPatchMatch = path.match(/^\/api\/admin\/students\/([^/]+)$/);
    if (method === 'PATCH' && stuPatchMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(stuPatchMatch[1]);
      const stu = await dbStore.db
        .prepare('SELECT student_id, uid, branch_id FROM students WHERE student_id = ?')
        .bind(id)
        .first<{ student_id: string; uid: string | null; branch_id: ServerBranchId }>();
      if (!stu) {
        return jsonResponse({ error: 'Student record not found.' }, 404);
      }
      const scope = auth.ctx.branchScope;
      if (scope !== 'all' && scope !== 'none' && stu.branch_id !== scope) {
        return jsonResponse({ error: 'Cross-branch student modification denied.' }, 403);
      }

      const { branchId, classId, batchId, academicSession, admissionStatus, accountStatus } = await readJsonBody<{
        branchId?: string;
        classId?: string;
        batchId?: string;
        academicSession?: string;
        admissionStatus?: AdmissionStatusValue;
        accountStatus?: 'active' | 'suspended';
      }>(req);

      const nextBranch = branchId ? toSafeBranch(branchId) : stu.branch_id;
      const nextAccountStatus = accountStatus === 'suspended' ? 'suspended' : 'active';
      const nextAdmissionStatus: AdmissionStatusValue =
        admissionStatus || (nextAccountStatus === 'suspended' ? 'Inactive' : 'Admitted');
      const now = dbStore.nowIso();

      const stmts = [
        dbStore.db
          .prepare(
            `UPDATE students
             SET branch_id = ?,
                 class_id = COALESCE(?, class_id),
                 batch_id = COALESCE(?, batch_id),
                 academic_session = COALESCE(?, academic_session),
                 admission_status = ?,
                 account_status = ?,
                 updated_at = ?
             WHERE student_id = ?`
          )
          .bind(
            nextBranch,
            classId ? classId.slice(0, 40) : null,
            batchId ? batchId.slice(0, 64) : null,
            academicSession ? academicSession.slice(0, 32) : null,
            nextAdmissionStatus,
            nextAccountStatus,
            now,
            id
          ),
      ];
      if (stu.uid) {
        const bump = nextAccountStatus === 'suspended' || nextAdmissionStatus === 'Inactive' ? 1 : 0;
        stmts.push(
          dbStore.db
            .prepare(
              `UPDATE auth_accounts
               SET branch_id = ?,
                   class_id = COALESCE(?, class_id),
                   batch_id = COALESCE(?, batch_id),
                   academic_session = COALESCE(?, academic_session),
                   admission_status = ?,
                   account_status = ?,
                   token_version = token_version + ?,
                   updated_at = ?
               WHERE uid = ?`
            )
            .bind(
              nextBranch,
              classId ? classId.slice(0, 40) : null,
              batchId ? batchId.slice(0, 64) : null,
              academicSession ? academicSession.slice(0, 32) : null,
              nextAdmissionStatus,
              nextAccountStatus,
              bump,
              now,
              stu.uid
            )
        );
      }
      await dbStore.db.batch(stmts);
      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: nextAccountStatus === 'suspended' ? 'STUDENT_DEACTIVATED' : 'STUDENT_PROFILE_UPDATED',
        targetPath: `students/${id}`,
        branchId: nextBranch,
        details: JSON.stringify({
          branchId: nextBranch,
          classId,
          batchId,
          admissionStatus: nextAdmissionStatus,
          accountStatus: nextAccountStatus,
        }),
      });
      return jsonResponse({
        updated: true,
        studentId: id,
        admissionStatus: nextAdmissionStatus,
        accountStatus: nextAccountStatus,
      });
    }

    if (method === 'GET' && path === '/api/admin/audit-logs') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const scope = auth.ctx.branchScope === 'none' ? 'all' : auth.ctx.branchScope;
      return jsonResponse({ logs: await dbStore.listAuditLogs(scope) });
    }

    // ADMIN-ASSISTED PASSWORD RESET APPROVAL & TEACHER ONBOARDING (ZERO PASSWORD VISIBILITY)
    if (method === 'GET' && path === '/api/admin/password-resets') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const scope = auth.ctx.branchScope === 'none' ? 'all' : auth.ctx.branchScope;
      return jsonResponse({ requests: await dbStore.listPasswordResetRequests(scope) });
    }

    const pwrActionMatch = path.match(/^\/api\/admin\/password-resets\/([^/]+)\/(approve|reject)$/);
    if (method === 'POST' && pwrActionMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const requestId = decodeURIComponent(pwrActionMatch[1]);
      const action = pwrActionMatch[2];
      const resetReq = await dbStore.getPasswordResetRequest(requestId);
      if (!resetReq) {
        return jsonResponse({ error: 'Password reset request not found.' }, 404);
      }
      const targetAcc = await dbStore.getAccountByUid(resetReq.target_uid);
      const scope = auth.ctx.branchScope;

      if (action === 'reject') {
        if (targetAcc && scope !== 'all' && scope !== 'none' && targetAcc.branch_id !== scope) {
          return jsonResponse({ error: 'Cross-branch password reset access denied.' }, 403);
        }
        const body = await readJsonBody<{ reason?: string }>(req).catch(() => ({} as { reason?: string }));
        const reason = String(body.reason || 'Identity verification unsuccessful').slice(0, 300);
        await dbStore.rejectPasswordResetRequest(requestId, auth.ctx.uid, reason);
        await dbStore.writeAuditLog({
          actorUid: auth.ctx.uid,
          actorRole: auth.ctx.role,
          action: 'PASSWORD_RESET_REJECTED',
          targetPath: `passwordResetRequests/${requestId}`,
          branchId: targetAcc?.branch_id || 'all',
          details: reason,
        });
        return jsonResponse({ rejected: true, requestId });
      }

      if (!targetAcc || targetAcc.role === 'admin') {
        return jsonResponse({ error: 'Target account cannot be reset via admin recovery portal.' }, 403);
      }
      if (scope !== 'all' && scope !== 'none' && targetAcc.branch_id !== scope) {
        return jsonResponse({ error: 'Cross-branch password reset approval denied.' }, 403);
      }
      if (resetReq.status === 'completed' || resetReq.status === 'rejected') {
        return jsonResponse({ error: `Request is already ${resetReq.status}.` }, 409);
      }

      const rawToken = generateResetToken();
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = Date.now() + 30 * 60 * 1000;
      await dbStore.approvePasswordResetRequest(requestId, auth.ctx.uid, tokenHash, expiresAt);

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'PASSWORD_RESET_APPROVED',
        targetPath: `passwordResetRequests/${requestId}`,
        branchId: targetAcc.branch_id,
        details: `Issued single-use 30-min recovery link for ${targetAcc.uid}.`,
      });

      return jsonResponse({
        approved: true,
        requestId,
        resetToken: rawToken,
        resetPath: `/#/login?resetToken=${encodeURIComponent(rawToken)}`,
        expiresAt,
      });
    }

    if (method === 'GET' && path === '/api/admin/teachers') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const scope = auth.ctx.branchScope === 'none' ? 'all' : auth.ctx.branchScope;
      const rows = await dbStore.listTeachers(scope);
      return jsonResponse({
        teachers: rows.map((row) => ({
          ...sanitizeAccount(row),
          hasPasswordSet: Boolean(row.password_hash),
          passwordUpdatedAt: row.password_updated_at || null,
        })),
      });
    }

    if (method === 'POST' && path === '/api/admin/teachers') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const body = await readJsonBody<Record<string, unknown>>(req);
      if ('password' in body || 'initialPassword' in body || 'temporaryPassword' in body) {
        return jsonResponse(
          {
            error:
              'Administrators cannot view, choose, or assign passwords for teachers. An encrypted one-time onboarding link will be issued so the teacher sets their own password.',
          },
          400
        );
      }

      const fullName = String(body.fullName || '').trim();
      const emailRaw = body.email ? String(body.email).trim().toLowerCase() : '';
      const phoneRaw = body.phoneNumber ? String(body.phoneNumber).trim() : '';
      const countryCode = String(body.countryCode || '+91');
      const subject = String(body.subject || 'Biology / Science').trim().slice(0, 100);
      const branchId = toSafeBranch(body.branchId ? String(body.branchId) : 'sobhan');
      const branchScopeRaw = body.branchScope ? String(body.branchScope) : branchId;
      const requestedScope: ServerBranchScope =
        branchScopeRaw === 'all' && auth.ctx.branchScope === 'all' ? 'all' : branchId;

      if (!fullName) {
        return jsonResponse({ error: 'Faculty full name is required.' }, 400);
      }
      if (!emailRaw && !phoneRaw) {
        return jsonResponse({ error: 'Provide either a faculty email address or mobile number.' }, 400);
      }
      if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
        return jsonResponse({ error: 'Enter a valid faculty email address.' }, 400);
      }

      let normalizedPhone: { e164: string; countryCode: string } | null = null;
      if (phoneRaw) {
        const norm = normalizePhoneNumber(countryCode, phoneRaw);
        normalizedPhone = { e164: norm.e164, countryCode: norm.countryCode };
      }

      if (emailRaw && (await dbStore.getAccountByEmail(emailRaw))) {
        return jsonResponse({ error: 'An account with this email address already exists.' }, 409);
      }
      if (normalizedPhone && (await dbStore.getAccountByPhone(normalizedPhone.e164))) {
        return jsonResponse({ error: 'An account with this mobile number already exists.' }, 409);
      }

      const allowedTeacherPerms = new Set(getDefaultPermissionsForRole('teacher'));
      const rawPerms = Array.isArray(body.permissions)
        ? body.permissions.map((p) => String(p).trim()).filter((p) => allowedTeacherPerms.has(p))
        : [];
      const finalPerms = rawPerms.length > 0 ? rawPerms : getDefaultPermissionsForRole('teacher');

      const uid = dbStore.generateId('tch_u');
      const now = dbStore.nowIso();
      const onboardingToken = generateResetToken();
      const tokenHash = await sha256Hex(onboardingToken);
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      const requestId = dbStore.generateId('pwr');

      await dbStore.db.batch([
        dbStore.db
          .prepare(
            `INSERT INTO auth_accounts (
              uid, student_id, full_name, phone_e164, country_code, email, password_hash,
              role, permissions_json, branch_id, branch_scope, curriculum, subject,
              registration_method, phone_verified, email_verified, admission_status, account_status, token_version, created_at, updated_at
            ) VALUES (?, NULL, ?, ?, ?, ?, NULL, 'teacher', ?, ?, ?, 'cbse', ?, 'admin_invited_teacher', ?, ?, 'Admitted', 'active', 1, ?, ?)`
          )
          .bind(
            uid,
            fullName.slice(0, 120),
            normalizedPhone?.e164 ?? null,
            normalizedPhone?.countryCode ?? countryCode,
            emailRaw || null,
            JSON.stringify(finalPerms),
            branchId,
            requestedScope,
            subject,
            normalizedPhone ? 1 : 0,
            emailRaw ? 1 : 0,
            now,
            now
          ),
        dbStore.db
          .prepare(
            `INSERT INTO password_reset_requests (
              request_id, target_uid, requested_role, identifier_submitted, verification_note,
              status, token_hash, token_expires_at, approved_by_uid, created_at, updated_at
            ) VALUES (?, ?, 'teacher', ?, 'Admin teacher account onboarding', 'token_issued', ?, ?, ?, ?, ?)`
          )
          .bind(requestId, uid, emailRaw || normalizedPhone!.e164, tokenHash, expiresAt, auth.ctx.uid, now, now),
      ]);

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'TEACHER_ACCOUNT_CREATED',
        targetPath: `teachers/${uid}`,
        branchId,
        details: `Created teacher ${fullName.slice(0, 80)} with passwordless onboarding link.`,
      });

      const createdAcc = (await dbStore.getAccountByUid(uid))!;
      return jsonResponse(
        {
          created: true,
          teacher: {
            ...sanitizeAccount(createdAcc),
            hasPasswordSet: false,
            passwordUpdatedAt: null,
          },
          onboardingToken,
          onboardingPath: `/#/login?resetToken=${encodeURIComponent(onboardingToken)}`,
          expiresAt,
        },
        201
      );
    }

    const teacherPatchMatch = path.match(/^\/api\/admin\/teachers\/([^/]+)$/);
    if (method === 'PATCH' && teacherPatchMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const uid = decodeURIComponent(teacherPatchMatch[1]);
      const existing = await dbStore.getAccountByUid(uid);
      if (!existing || existing.role !== 'teacher') {
        return jsonResponse({ error: 'Teacher account not found.' }, 404);
      }
      const adminScope = auth.ctx.branchScope;
      if (adminScope !== 'all' && adminScope !== 'none' && existing.branch_id !== adminScope) {
        return jsonResponse({ error: 'Cross-branch teacher modification denied.' }, 403);
      }

      const { branchId, branchScope, subject, permissions, accountStatus } = await readJsonBody<{
        branchId?: string;
        branchScope?: ServerBranchScope;
        subject?: string;
        permissions?: string[];
        accountStatus?: 'active' | 'suspended';
      }>(req);

      const nextBranch = branchId ? toSafeBranch(branchId) : existing.branch_id;
      const nextScope: ServerBranchScope =
        branchScope === 'all' && adminScope === 'all' ? 'all' : branchScope ? toSafeBranch(branchScope) : existing.branch_scope;
      const nextStatus = accountStatus === 'suspended' ? 'suspended' : 'active';
      const allowedPerms = new Set(getDefaultPermissionsForRole('teacher'));
      const nextPermsJson = Array.isArray(permissions)
        ? JSON.stringify(permissions.map((p) => String(p).trim()).filter((p) => allowedPerms.has(p)))
        : existing.permissions_json || JSON.stringify(getDefaultPermissionsForRole('teacher'));
      const bump = nextStatus === 'suspended' ? 1 : 0;
      const now = dbStore.nowIso();

      await dbStore.db
        .prepare(
          `UPDATE auth_accounts
           SET branch_id = ?, branch_scope = ?, subject = COALESCE(?, subject), permissions_json = ?,
               account_status = ?, token_version = token_version + ?, updated_at = ?
           WHERE uid = ?`
        )
        .bind(nextBranch, nextScope, subject ? subject.slice(0, 100) : null, nextPermsJson, nextStatus, bump, now, uid)
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: nextStatus === 'suspended' ? 'TEACHER_SUSPENDED' : 'TEACHER_UPDATED',
        targetPath: `teachers/${uid}`,
        branchId: nextBranch,
        details: `Updated teacher permissions/status (${nextStatus}).`,
      });

      const updated = (await dbStore.getAccountByUid(uid))!;
      return jsonResponse({
        updated: true,
        teacher: {
          ...sanitizeAccount(updated),
          hasPasswordSet: Boolean(updated.password_hash),
          passwordUpdatedAt: updated.password_updated_at || null,
        },
      });
    }

    if (method === 'GET' && path === '/api/teacher/students') {
      const auth = await requireStaffOrAdmin();
      if (auth instanceof Response) return auth;
      if (!hasPermission(auth.ctx, 'view_assigned_students')) {
        return jsonResponse({ error: 'Your account lacks view_assigned_students permission.' }, 403);
      }
      const dbStore = await requireDb();
      const scope: ServerBranchScope =
        auth.ctx.role === 'admin' || auth.ctx.branchScope === 'all' ? 'all' : auth.ctx.branchId;
      const rows = (await dbStore.listStudents(scope)) as Array<Record<string, unknown>>;
      return jsonResponse({
        students: rows.map((r) => ({
          studentId: r.student_id,
          fullName: r.full_name,
          classId: r.class_id,
          subject: r.subject,
          branchId: r.branch_id,
          batchId: r.batch_id,
          academicSession: r.academic_session,
          curriculum: r.curriculum,
          admissionStatus: r.admission_status,
          accountStatus: r.account_status,
          feeStatus: r.fee_status,
        })),
      });
    }

    // =========================================================================
    // ADMIN PUBLIC SITE & CONTENT CMS ROUTES
    // =========================================================================

    if (method === 'PUT' && path === '/api/admin/site-config/branches') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const { branches } = await readJsonBody<{
        branches?: Array<{
          id: string;
          name: string;
          shortName?: string;
          address: string;
          timings?: string;
          mapsUrl?: string;
          phone?: string;
          badge?: string;
          accessibilityNote?: string;
          ratingLabel?: string;
        }>;
      }>(req);

      if (!Array.isArray(branches) || branches.length === 0) {
        return jsonResponse({ error: 'At least one branch configuration is required.' }, 400);
      }
      for (const b of branches) {
        const mapsUrl = String(b.mapsUrl || '').trim();
        if (mapsUrl && !isSafePublicUrlOrAssetPath(mapsUrl)) {
          return jsonResponse({ error: 'Branch Google Maps link must be a valid http/https URL.' }, 400);
        }
      }

      const now = dbStore.nowIso();
      const sql = `INSERT INTO site_branches (
        id, name, short_name, address, timings, maps_url, phone, badge, accessibility_note, rating_label, sort_order, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        short_name = excluded.short_name,
        address = excluded.address,
        timings = excluded.timings,
        maps_url = excluded.maps_url,
        phone = excluded.phone,
        badge = excluded.badge,
        accessibility_note = excluded.accessibility_note,
        rating_label = excluded.rating_label,
        sort_order = excluded.sort_order,
        updated_at = excluded.updated_at`;

      await dbStore.db.batch(
        branches.map((b, idx) => {
          const id =
            String(b.id || `branch_${idx + 1}`)
              .replace(/[^a-zA-Z0-9_-]/g, '')
              .slice(0, 40) || `branch_${idx + 1}`;
          return dbStore.db
            .prepare(sql)
            .bind(
              id,
              String(b.name || 'ERI Branch').trim().slice(0, 120),
              String(b.shortName || b.name || 'ERI Branch').trim().slice(0, 120),
              String(b.address || '').trim().slice(0, 260),
              String(b.timings || '').trim().slice(0, 140),
              String(b.mapsUrl || '').trim(),
              String(b.phone || '').trim().slice(0, 40),
              String(b.badge || '').trim().slice(0, 80),
              String(b.accessibilityNote || '').trim().slice(0, 200),
              String(b.ratingLabel || '').trim().slice(0, 80),
              idx + 1,
              now
            );
        })
      );

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'SITE_BRANCHES_UPDATED',
        targetPath: 'siteConfig/branches',
        branchId: 'all',
        details: `Updated ${branches.length} branch records`,
      });
      return jsonResponse({ updated: true, branches: (await dbStore.getPublicSiteData()).branches });
    }

    if (method === 'PUT' && path === '/api/admin/site-config/contact') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const {
        phonePrimary = '+91 7319785754',
        whatsappNumber = '917319785754',
        email = 'educationrevolution90@gmail.com',
        instagramUrl = '',
        youtubeUrl = '',
        facebookUrl = '',
        telegramUrl = '',
      } = await readJsonBody<Record<string, string>>(req);

      for (const urlVal of [instagramUrl, youtubeUrl, facebookUrl, telegramUrl]) {
        if (urlVal && !isSafePublicUrlOrAssetPath(urlVal)) {
          return jsonResponse({ error: 'Social URLs must use valid http:// or https:// links.' }, 400);
        }
      }

      const now = dbStore.nowIso();
      await dbStore.db
        .prepare(
          `INSERT INTO site_contact (
            id, phone_primary, whatsapp_number, email, instagram_url, youtube_url, facebook_url, telegram_url, updated_at
          ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            phone_primary = excluded.phone_primary,
            whatsapp_number = excluded.whatsapp_number,
            email = excluded.email,
            instagram_url = excluded.instagram_url,
            youtube_url = excluded.youtube_url,
            facebook_url = excluded.facebook_url,
            telegram_url = excluded.telegram_url,
            updated_at = excluded.updated_at`
        )
        .bind(
          String(phonePrimary).trim().slice(0, 40),
          String(whatsappNumber).replace(/[^\d]/g, '').slice(0, 20),
          String(email).trim().slice(0, 140),
          String(instagramUrl || '').trim().slice(0, 260),
          String(youtubeUrl || '').trim().slice(0, 260),
          String(facebookUrl || '').trim().slice(0, 260),
          String(telegramUrl || '').trim().slice(0, 260),
          now
        )
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'SITE_CONTACT_UPDATED',
        targetPath: 'siteConfig/contact',
        branchId: 'all',
      });
      return jsonResponse({ updated: true, contact: (await dbStore.getPublicSiteData()).contact });
    }

    if (method === 'POST' && path === '/api/admin/content/posters') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const {
        id,
        title,
        subtitle = '',
        badge = 'ERI Update',
        imageUrl = '',
        imageBase64,
        ctaLabel = 'Enquire Now',
        ctaAction = 'scroll_enquiry',
        ctaTarget = '',
        accent = 'navy',
        sortOrder = 10,
      } = await readJsonBody<{
        id?: string;
        title?: string;
        subtitle?: string;
        badge?: string;
        imageUrl?: string;
        imageBase64?: string;
        ctaLabel?: string;
        ctaAction?: string;
        ctaTarget?: string;
        accent?: string;
        sortOrder?: number;
      }>(req);

      if (!title?.trim()) {
        return jsonResponse({ error: 'Poster title is required.' }, 400);
      }
      let resolvedImg = String(imageUrl || '').trim();
      if (imageBase64) {
        resolvedImg = sanitizeValidatedImageDataUrl(imageBase64);
      } else if (resolvedImg && !isSafePublicUrlOrAssetPath(resolvedImg)) {
        return jsonResponse({ error: 'Poster image URL must be an https URL or local /assets path.' }, 400);
      }

      const posterId = id?.trim() || dbStore.generateId('poster');
      await dbStore.db
        .prepare(
          `INSERT INTO site_posters (
            id, title, subtitle, badge, image_url, cta_label, cta_action, cta_target, accent, sort_order, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            subtitle = excluded.subtitle,
            badge = excluded.badge,
            image_url = excluded.image_url,
            cta_label = excluded.cta_label,
            cta_action = excluded.cta_action,
            cta_target = excluded.cta_target,
            accent = excluded.accent,
            sort_order = excluded.sort_order`
        )
        .bind(
          posterId,
          title.trim().slice(0, 120),
          String(subtitle).trim().slice(0, 240),
          String(badge).trim().slice(0, 60),
          resolvedImg,
          String(ctaLabel).trim().slice(0, 40) || 'Enquire Now',
          String(ctaAction).trim().slice(0, 40) || 'scroll_enquiry',
          String(ctaTarget).trim().slice(0, 120),
          String(accent).trim().slice(0, 24) || 'navy',
          Number(sortOrder) || 10,
          dbStore.nowIso()
        )
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'POSTER_SAVED',
        targetPath: `sitePosters/${posterId}`,
        branchId: 'all',
        details: title.trim().slice(0, 80),
      });
      return jsonResponse({ saved: true, id: posterId, posters: (await dbStore.getPublicSiteData()).posters }, 201);
    }

    const posterDelMatch = path.match(/^\/api\/admin\/content\/posters\/([^/]+)$/);
    if (method === 'DELETE' && posterDelMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(posterDelMatch[1]);
      const res = await dbStore.db.prepare('DELETE FROM site_posters WHERE id = ?').bind(id).run();
      if (!res.meta.changes) return jsonResponse({ error: 'Poster not found.' }, 404);
      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'POSTER_DELETED',
        targetPath: `sitePosters/${id}`,
        branchId: 'all',
      });
      return jsonResponse({ deleted: true, posters: (await dbStore.getPublicSiteData()).posters });
    }

    if (method === 'POST' && path === '/api/admin/content/courses') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const {
        id,
        tag = 'Classes 4–10',
        tagColor = 'blue',
        title,
        boards = 'CBSE | ICSE',
        highlights = [],
        feeSummary = 'Contact branch desk for current fee',
        overview = '',
        scheduleNote = 'Offline & Online batches available',
        imageUrl = '',
        sortOrder = 10,
      } = await readJsonBody<{
        id?: string;
        tag?: string;
        tagColor?: string;
        title?: string;
        boards?: string;
        highlights?: string[];
        feeSummary?: string;
        overview?: string;
        scheduleNote?: string;
        imageUrl?: string;
        sortOrder?: number;
      }>(req);

      if (!title?.trim()) return jsonResponse({ error: 'Course title is required.' }, 400);
      if (imageUrl && !isSafePublicUrlOrAssetPath(imageUrl)) {
        return jsonResponse({ error: 'Invalid course image path.' }, 400);
      }
      const courseId = id?.trim() || dbStore.generateId('course');
      const cleanHighlights = Array.isArray(highlights) ? highlights.map((h) => String(h).trim()).filter(Boolean) : [];
      await dbStore.db
        .prepare(
          `INSERT INTO site_courses (
            id, tag, tag_color, title, boards, highlights_json, fee_summary, overview, schedule_note, image_url, sort_order, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            tag = excluded.tag,
            tag_color = excluded.tag_color,
            title = excluded.title,
            boards = excluded.boards,
            highlights_json = excluded.highlights_json,
            fee_summary = excluded.fee_summary,
            overview = excluded.overview,
            schedule_note = excluded.schedule_note,
            image_url = excluded.image_url,
            sort_order = excluded.sort_order`
        )
        .bind(
          courseId,
          String(tag).trim().slice(0, 40),
          String(tagColor).trim().slice(0, 20),
          title.trim().slice(0, 120),
          String(boards).trim().slice(0, 80),
          JSON.stringify(cleanHighlights),
          String(feeSummary).trim().slice(0, 120),
          String(overview).trim().slice(0, 500),
          String(scheduleNote).trim().slice(0, 200),
          String(imageUrl || '').trim(),
          Number(sortOrder) || 10,
          dbStore.nowIso()
        )
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'COURSE_SAVED',
        targetPath: `siteCourses/${courseId}`,
        branchId: 'all',
        details: title.trim().slice(0, 80),
      });
      return jsonResponse({ saved: true, id: courseId, courses: (await dbStore.getPublicSiteData()).courses }, 201);
    }

    const courseDelMatch = path.match(/^\/api\/admin\/content\/courses\/([^/]+)$/);
    if (method === 'DELETE' && courseDelMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(courseDelMatch[1]);
      const res = await dbStore.db.prepare('DELETE FROM site_courses WHERE id = ?').bind(id).run();
      if (!res.meta.changes) return jsonResponse({ error: 'Course not found.' }, 404);
      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'COURSE_DELETED',
        targetPath: `siteCourses/${id}`,
        branchId: 'all',
      });
      return jsonResponse({ deleted: true, courses: (await dbStore.getPublicSiteData()).courses });
    }

    if (method === 'POST' && path === '/api/admin/content/teachers') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const {
        id,
        name,
        role = 'Senior Faculty',
        subjects = '',
        experience = '',
        bio = '',
        photoUrl = '',
        photoBase64,
        introNotes = '',
        sortOrder = 10,
      } = await readJsonBody<Record<string, string | number | undefined>>(req);

      if (!name || !String(name).trim()) {
        return jsonResponse({ error: 'Teacher name is required.' }, 400);
      }
      let resolvedPhoto = String(photoUrl || '').trim();
      if (photoBase64 && typeof photoBase64 === 'string') {
        resolvedPhoto = sanitizeValidatedImageDataUrl(photoBase64);
      } else if (resolvedPhoto && !isSafePublicUrlOrAssetPath(resolvedPhoto)) {
        return jsonResponse({ error: 'Invalid teacher photo URL.' }, 400);
      }

      const teacherId = (id ? String(id).trim() : '') || dbStore.generateId('teacher');
      await dbStore.db
        .prepare(
          `INSERT INTO site_teachers (
            id, name, role, subjects, experience, bio, photo_url, intro_notes, sort_order, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            role = excluded.role,
            subjects = excluded.subjects,
            experience = excluded.experience,
            bio = excluded.bio,
            photo_url = excluded.photo_url,
            intro_notes = excluded.intro_notes,
            sort_order = excluded.sort_order`
        )
        .bind(
          teacherId,
          String(name).trim().slice(0, 100),
          String(role).trim().slice(0, 120),
          String(subjects).trim().slice(0, 160),
          String(experience).trim().slice(0, 100),
          String(bio).trim().slice(0, 500),
          resolvedPhoto,
          String(introNotes).trim().slice(0, 400),
          Number(sortOrder) || 10,
          dbStore.nowIso()
        )
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'TEACHER_SAVED',
        targetPath: `siteTeachers/${teacherId}`,
        branchId: 'all',
        details: String(name).trim(),
      });
      return jsonResponse({ saved: true, id: teacherId, teachers: (await dbStore.getPublicSiteData()).teachers }, 201);
    }

    const teacherDelMatch = path.match(/^\/api\/admin\/content\/teachers\/([^/]+)$/);
    if (method === 'DELETE' && teacherDelMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(teacherDelMatch[1]);
      const res = await dbStore.db.prepare('DELETE FROM site_teachers WHERE id = ?').bind(id).run();
      if (!res.meta.changes) return jsonResponse({ error: 'Teacher not found.' }, 404);
      return jsonResponse({ deleted: true, teachers: (await dbStore.getPublicSiteData()).teachers });
    }

    if (method === 'POST' && path === '/api/admin/content/videos') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const {
        id,
        title,
        subject = 'Biology',
        classLevel = 'Class 10',
        teacherName = 'Chand Sir',
        duration = '20:00',
        thumbnailUrl = '/assets/aistudio/classroom_pic__1__4faab833.png',
        description = '',
        keyTopics = [],
        isFeaturedPreview = false,
        sortOrder = 10,
      } = await readJsonBody<{
        id?: string;
        title?: string;
        subject?: string;
        classLevel?: string;
        teacherName?: string;
        duration?: string;
        thumbnailUrl?: string;
        description?: string;
        keyTopics?: string[];
        isFeaturedPreview?: boolean;
        sortOrder?: number;
      }>(req);

      if (!title?.trim()) return jsonResponse({ error: 'Video title is required.' }, 400);
      if (thumbnailUrl && !isSafePublicUrlOrAssetPath(thumbnailUrl)) {
        return jsonResponse({ error: 'Invalid thumbnail URL.' }, 400);
      }
      const videoId = id?.trim() || dbStore.generateId('vid');
      const cleanTopics = Array.isArray(keyTopics) ? keyTopics.map((t) => String(t).trim()).filter(Boolean) : [];
      await dbStore.db
        .prepare(
          `INSERT INTO site_videos (
            id, title, subject, class_level, teacher_name, duration, thumbnail_url, description, key_topics_json, is_featured_preview, sort_order, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            subject = excluded.subject,
            class_level = excluded.class_level,
            teacher_name = excluded.teacher_name,
            duration = excluded.duration,
            thumbnail_url = excluded.thumbnail_url,
            description = excluded.description,
            key_topics_json = excluded.key_topics_json,
            is_featured_preview = excluded.is_featured_preview,
            sort_order = excluded.sort_order`
        )
        .bind(
          videoId,
          title.trim().slice(0, 140),
          String(subject).trim().slice(0, 60),
          String(classLevel).trim().slice(0, 40),
          String(teacherName).trim().slice(0, 80),
          String(duration).trim().slice(0, 20),
          String(thumbnailUrl).trim(),
          String(description).trim().slice(0, 500),
          JSON.stringify(cleanTopics),
          isFeaturedPreview ? 1 : 0,
          Number(sortOrder) || 10,
          dbStore.nowIso()
        )
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'VIDEO_SAVED',
        targetPath: `siteVideos/${videoId}`,
        branchId: 'all',
        details: title.trim(),
      });
      return jsonResponse({ saved: true, id: videoId, videos: (await dbStore.getPublicSiteData()).videos }, 201);
    }

    const videoDelMatch = path.match(/^\/api\/admin\/content\/videos\/([^/]+)$/);
    if (method === 'DELETE' && videoDelMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(videoDelMatch[1]);
      const res = await dbStore.db.prepare('DELETE FROM site_videos WHERE id = ?').bind(id).run();
      if (!res.meta.changes) return jsonResponse({ error: 'Video not found.' }, 404);
      return jsonResponse({ deleted: true, videos: (await dbStore.getPublicSiteData()).videos });
    }

    if (method === 'POST' && path === '/api/admin/content/announcements') {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const {
        id,
        title,
        category = 'Institute Notice',
        dateLabel = '2026–27 Session',
        body,
        ctaLabel = 'Enquire Now',
      } = await readJsonBody<Record<string, string | undefined>>(req);
      if (!title?.trim() || !body?.trim()) {
        return jsonResponse({ error: 'Announcement title and body are required.' }, 400);
      }
      const annId = id?.trim() || dbStore.generateId('ann_site');
      await dbStore.db
        .prepare(
          `INSERT INTO site_announcements (id, title, category, date_label, body, cta_label, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             category = excluded.category,
             date_label = excluded.date_label,
             body = excluded.body,
             cta_label = excluded.cta_label`
        )
        .bind(
          annId,
          title.trim().slice(0, 140),
          String(category).trim().slice(0, 60),
          String(dateLabel).trim().slice(0, 60),
          body.trim().slice(0, 500),
          String(ctaLabel).trim().slice(0, 40),
          dbStore.nowIso()
        )
        .run();

      await dbStore.writeAuditLog({
        actorUid: auth.ctx.uid,
        actorRole: auth.ctx.role,
        action: 'SITE_ANNOUNCEMENT_SAVED',
        targetPath: `siteAnnouncements/${annId}`,
        branchId: 'all',
        details: title.trim(),
      });
      return jsonResponse(
        { saved: true, id: annId, announcements: (await dbStore.getPublicSiteData()).announcements },
        201
      );
    }

    const annDelMatch = path.match(/^\/api\/admin\/content\/announcements\/([^/]+)$/);
    if (method === 'DELETE' && annDelMatch) {
      const auth = await requireAdmin();
      if (auth instanceof Response) return auth;
      const dbStore = await requireDb();
      const id = decodeURIComponent(annDelMatch[1]);
      const res = await dbStore.db.prepare('DELETE FROM site_announcements WHERE id = ?').bind(id).run();
      if (!res.meta.changes) return jsonResponse({ error: 'Announcement not found.' }, 404);
      return jsonResponse({ deleted: true, announcements: (await dbStore.getPublicSiteData()).announcements });
    }

    // =========================================================================
    // LIVEKIT WEBRTC TOKEN MINTING (ONLINE CLASSES)
    // =========================================================================

    if (method === 'POST' && path === '/api/livekit/token') {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      if (
        auth.ctx.accountStatus !== 'active' ||
        auth.ctx.admissionStatus === 'Inactive' ||
        auth.ctx.admissionStatus === 'Rejected'
      ) {
        return jsonResponse({ error: 'Active enrollment required to join LiveKit virtual classrooms.' }, 403);
      }

      const body = await readJsonBody<{ roomName?: string }>(req).catch(() => ({} as { roomName?: string }));
      const rawRoom = String(body.roomName || 'eri-live-classroom')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
      const roomName = rawRoom || 'eri-live-classroom';
      const isHost = auth.ctx.role === 'admin' || auth.ctx.role === 'teacher';

      try {
        const result = await mintLiveKitToken(env, {
          roomName,
          identity: auth.ctx.uid,
          displayName: auth.ctx.displayName,
          canPublish: isHost,
          roomAdmin: isHost,
        });
        if (store) {
          await store.writeAuditLog({
            actorUid: auth.ctx.uid,
            actorRole: auth.ctx.role,
            action: 'LIVEKIT_TOKEN_ISSUED',
            targetPath: `liveRooms/${roomName}`,
            branchId: auth.ctx.branchId,
            details: `canPublish=${isHost}`,
          });
        }
        return jsonResponse(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'LiveKit configuration unavailable.';
        return jsonResponse({ error: msg }, 503);
      }
    }

    // =========================================================================
    // WHATSAPP BUSINESS CLOUD API (ADMIN / STAFF ONLY)
    // =========================================================================

    if (method === 'POST' && path === '/api/whatsapp/dispatch') {
      const auth = await requireStaffOrAdmin();
      if (auth instanceof Response) return auth;
      const limited = await rateLimitOrRespond(req, env, 'whatsapp_dispatch', 30, 60 * 1000);
      if (limited) return limited;

      const token = env.WHATSAPP_ACCESS_TOKEN?.trim();
      const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      if (!token || !phoneNumberId) {
        return jsonResponse(
          {
            error:
              'WhatsApp Business Cloud API credentials (WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID) are not configured. No message was delivered.',
          },
          503
        );
      }

      const { toPhone, message } = await readJsonBody<{ toPhone?: string; message?: string }>(req);
      const cleanDigits = String(toPhone || '').replace(/[^\d]/g, '');
      if (cleanDigits.length < 10 || cleanDigits.length > 15 || !message?.trim()) {
        return jsonResponse({ error: 'Valid recipient phone digits (10–15 digits) and message are required.' }, 400);
      }

      const waRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanDigits,
          type: 'text',
          text: { body: message.trim().slice(0, 1024) },
        }),
      });
      const waJson = (await waRes.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      const messageId = waJson.messages?.[0]?.id;
      if (!waRes.ok || !messageId) {
        if (store) {
          await store.writeAuditLog({
            actorUid: auth.ctx.uid,
            actorRole: auth.ctx.role,
            action: 'WHATSAPP_DISPATCH_FAILED',
            targetPath: 'whatsapp/messages',
            branchId: auth.ctx.branchId,
            details: waJson.error?.message || `HTTP ${waRes.status}`,
          });
        }
        return jsonResponse(
          {
            dispatched: false,
            error: waJson.error?.message || `WhatsApp Cloud API rejected message (HTTP ${waRes.status}).`,
          },
          waRes.status >= 400 ? waRes.status : 502
        );
      }

      if (store) {
        await store.writeAuditLog({
          actorUid: auth.ctx.uid,
          actorRole: auth.ctx.role,
          action: 'WHATSAPP_DISPATCH_CONFIRMED',
          targetPath: 'whatsapp/messages',
          branchId: auth.ctx.branchId,
          details: `messageId=${messageId}`,
        });
      }
      return jsonResponse({ dispatched: true, messageId });
    }

    // =========================================================================
    // RAZORPAY OPTIONAL PAYMENT GATEWAY (DISABLED BY DEFAULT)
    // =========================================================================

    if (method === 'POST' && path === '/api/payments/razorpay/create-order') {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      if (env.RAZORPAY_ENABLED !== 'true') {
        return jsonResponse(
          {
            error:
              'Online Razorpay payments are currently disabled (RAZORPAY_ENABLED != "true"). Record offline/counter fees in Fee Management.',
          },
          503
        );
      }
      const keyId = env.RAZORPAY_KEY_ID?.trim();
      const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
      if (!keyId || !keySecret) {
        return jsonResponse({ error: 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are not configured.' }, 503);
      }

      const dbStore = await requireDb();
      const { amountInr, currency = 'INR', receipt, notes } = await readJsonBody<{
        amountInr?: number;
        currency?: string;
        receipt?: string;
        notes?: Record<string, string>;
      }>(req);

      const amount = Number(amountInr);
      if (!Number.isFinite(amount) || amount < 1 || amount > 500000) {
        return jsonResponse({ error: 'Payment amountInr must be between ₹1 and ₹5,00,000.' }, 400);
      }
      const amountPaise = Math.round(amount * 100);
      const safeCurrency = currency === 'USD' || currency === 'AED' || currency === 'GBP' ? currency : 'INR';
      const safeReceipt = String(receipt || `eri_rcpt_${Date.now()}`).slice(0, 40);

      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: safeCurrency,
          receipt: safeReceipt,
          notes: { ...(notes || {}), uid: auth.ctx.uid },
        }),
      });
      const orderJson = (await rzpRes.json().catch(() => ({}))) as {
        id?: string;
        amount?: number;
        currency?: string;
        error?: { description?: string };
      };
      if (!rzpRes.ok || !orderJson.id) {
        return jsonResponse(
          { error: orderJson.error?.description || `Razorpay order creation failed (HTTP ${rzpRes.status}).` },
          rzpRes.status >= 400 ? rzpRes.status : 502
        );
      }

      const now = dbStore.nowIso();
      await dbStore.db
        .prepare(
          `INSERT INTO payment_orders (
            order_id, uid, student_id, amount_paise, currency, receipt, status, notes_json, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, 'created', ?, ?, ?)`
        )
        .bind(orderJson.id, auth.ctx.uid, amountPaise, safeCurrency, safeReceipt, JSON.stringify(notes || {}), now, now)
        .run();

      return jsonResponse({
        order: { id: orderJson.id, amount: orderJson.amount ?? amountPaise, currency: orderJson.currency ?? safeCurrency },
        keyId,
      });
    }

    if (method === 'POST' && path === '/api/payments/razorpay/verify-signature') {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      if (env.RAZORPAY_ENABLED !== 'true') {
        return jsonResponse({ error: 'Online Razorpay signature verification is currently disabled.' }, 503);
      }
      const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
      if (!keySecret) {
        return jsonResponse({ error: 'RAZORPAY_KEY_SECRET is not configured.' }, 503);
      }
      const dbStore = await requireDb();
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await readJsonBody<{
        razorpay_order_id?: string;
        razorpay_payment_id?: string;
        razorpay_signature?: string;
      }>(req);

      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return jsonResponse({ error: 'Missing Razorpay payment verification fields.' }, 400);
      }
      const orderRow = await dbStore.db
        .prepare('SELECT order_id, uid FROM payment_orders WHERE order_id = ?')
        .bind(razorpay_order_id)
        .first<{ order_id: string; uid: string }>();
      if (orderRow && orderRow.uid !== auth.ctx.uid && auth.ctx.role !== 'admin') {
        return jsonResponse({ error: 'Unauthorized to verify another user payment order.' }, 403);
      }

      const valid = await verifyRazorpayHmacHex(
        `${razorpay_order_id}|${razorpay_payment_id}`,
        razorpay_signature,
        keySecret
      );
      if (!valid) {
        return jsonResponse({ verified: false, error: 'Invalid Razorpay payment signature.' }, 401);
      }

      if (orderRow) {
        await dbStore.db
          .prepare(
            `UPDATE payment_orders
             SET status = 'verified', payment_id = ?, signature_verified = 1, updated_at = ?
             WHERE order_id = ?`
          )
          .bind(razorpay_payment_id, dbStore.nowIso(), razorpay_order_id)
          .run();
      }
      return jsonResponse({ verified: true, orderId: razorpay_order_id, paymentId: razorpay_payment_id });
    }

    if (method === 'POST' && path === '/api/payments/razorpay/webhook') {
      if (env.RAZORPAY_ENABLED !== 'true') {
        return jsonResponse({ error: 'Online Razorpay webhooks are currently disabled.' }, 503);
      }
      const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET?.trim();
      if (!webhookSecret) {
        return jsonResponse({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' }, 503);
      }
      const signature = req.headers.get('x-razorpay-signature') || '';
      const rawPayload = await req.text();
      if (!(await verifyRazorpayHmacHex(rawPayload, signature, webhookSecret))) {
        return jsonResponse({ error: 'Invalid Razorpay webhook signature.' }, 401);
      }
      const event = JSON.parse(rawPayload || '{}') as {
        event?: string;
        payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
      };
      const orderId = event.payload?.payment?.entity?.order_id;
      const paymentId = event.payload?.payment?.entity?.id;
      if (store && orderId) {
        const nextStatus =
          event.event === 'payment.captured' || event.event === 'order.paid'
            ? 'paid'
            : event.event === 'payment.failed'
            ? 'failed'
            : 'webhook_received';
        await store.db
          .prepare(
            `UPDATE payment_orders
             SET status = ?, payment_id = COALESCE(?, payment_id), webhook_event = ?, updated_at = ?
             WHERE order_id = ?`
          )
          .bind(nextStatus, paymentId ?? null, event.event || 'unknown', store.nowIso(), orderId)
          .run();
      }
      return jsonResponse({ received: true, event: event.event || 'unknown' });
    }

    // =========================================================================
    // GEMINI AI ROUTES (CLOUDFLARE FETCH REST API — NO NODE DEPS)
    // =========================================================================

    if (method === 'POST' && path === '/api/ai/generate-questions') {
      const auth = await requireStaffOrAdmin();
      if (auth instanceof Response) return auth;
      if (!hasPermission(auth.ctx, 'generate_questions')) {
        return jsonResponse({ error: 'Missing permission: generate_questions.' }, 403);
      }
      const apiKey = env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return jsonResponse({ error: 'GEMINI_API_KEY is not configured in server secrets.' }, 503);
      }

      const {
        subject = 'Biology',
        classLevel = 'Class 12',
        topic = 'Molecular Inheritance',
        curriculum = 'CBSE',
        count = 5,
        fileBase64,
        fileMimeType,
        sourceNotes,
      } = await readJsonBody<{
        subject?: string;
        classLevel?: string;
        topic?: string;
        curriculum?: string;
        count?: number;
        fileBase64?: string;
        fileMimeType?: string;
        sourceNotes?: string;
      }>(req);

      const clampedCount = Math.min(Math.max(Number(count) || 5, 1), 12);
      const instructionPrompt = `You are a senior academic assessment author for Education Revolution Institute (${curriculum}, ${classLevel}, Subject: ${subject}).
Generate exactly ${clampedCount} high-quality exam questions focused on topic "${topic}".
Include a balanced mix of MCQs (4 distinct options and zero-indexed correctIdx 0..3) and 1-2 short subjective board-style questions (type: "subj" with a grading rubric).
Keep every prompt unambiguous, academically accurate, and suitable for teacher review before publishing.
${sourceNotes ? `Base questions on these syllabus notes:\n${sourceNotes.slice(0, 8000)}` : ''}`;

      const parts: Array<{ text: string } | { inline_data: { mime_type: string; data: string } }> = [];
      if (fileBase64 && fileMimeType) {
        parts.push({ inline_data: { mime_type: fileMimeType, data: fileBase64 } });
      }
      parts.push({ text: instructionPrompt });

      const aiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    type: { type: 'STRING' },
                    topic: { type: 'STRING' },
                    prompt: { type: 'STRING' },
                    options: { type: 'ARRAY', items: { type: 'STRING' } },
                    correctIdx: { type: 'INTEGER' },
                    rubric: { type: 'STRING' },
                  },
                  required: ['type', 'topic', 'prompt'],
                },
              },
            },
          }),
        }
      );
      const aiJson = (await aiRes.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        error?: { message?: string };
      };
      if (!aiRes.ok) {
        return jsonResponse(
          { error: 'Gemini question generation failed.', details: aiJson.error?.message || `HTTP ${aiRes.status}` },
          502
        );
      }
      const rawText = aiJson.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const parsed = JSON.parse(rawText.trim());
      return jsonResponse({ questions: Array.isArray(parsed) ? parsed : [] });
    }

    if (method === 'POST' && path === '/api/ai/adaptive-recommendations') {
      const auth = await requireAuth();
      if (auth instanceof Response) return auth;
      const apiKey = env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return jsonResponse({ error: 'GEMINI_API_KEY is not configured in server secrets.' }, 503);
      }

      const {
        studentName = 'Scholar',
        curriculum = 'CBSE',
        weakTopics = [],
        videoProgressSummary = [],
      } = await readJsonBody<{
        studentName?: string;
        curriculum?: string;
        weakTopics?: string[];
        videoProgressSummary?: Array<{ title: string; progressPct: number }>;
      }>(req);

      const prompt = `Analyze student ${studentName} (${curriculum}) learning signals:
Weak exam topics: ${weakTopics.length ? weakTopics.join(', ') : 'None flagged yet'}
Recent lecture completion: ${
        videoProgressSummary.length
          ? videoProgressSummary.map((v) => `${v.title}: ${v.progressPct}%`).join('; ')
          : 'No video logs yet'
      }
Provide 3 concrete, explainable study recommendations linking weak topics to revision actions, practice checkpoints, and science lab simulations.`;

      const aiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    topic: { type: 'STRING' },
                    reason: { type: 'STRING' },
                    nextAction: { type: 'STRING' },
                    priority: { type: 'STRING' },
                  },
                  required: ['topic', 'reason', 'nextAction', 'priority'],
                },
              },
            },
          }),
        }
      );
      const aiJson = (await aiRes.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        error?: { message?: string };
      };
      if (!aiRes.ok) {
        return jsonResponse(
          { error: 'Adaptive recommendation service failed.', details: aiJson.error?.message || `HTTP ${aiRes.status}` },
          502
        );
      }
      const rawText = aiJson.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const recommendations = JSON.parse(rawText.trim());
      return jsonResponse({ recommendations: Array.isArray(recommendations) ? recommendations : [] });
    }

    return jsonResponse({ error: `API route not found: ${method} ${path}` }, 404);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Internal server error.';
    const status = msg.includes('already')
      ? 409
      : msg.includes('not configured') || msg.includes('binding')
      ? 503
      : 400;
    return jsonResponse({ error: msg }, status);
  }
}
