import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, Type } from '@google/genai';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  computeLockoutDurationMs,
  generateCsrfToken,
  generateResetToken,
  getDefaultPermissionsForRole,
  hashPassword,
  isEmailNotificationConfigured,
  maskPhoneNumber,
  mintLiveKitToken,
  needsPasswordRehash,
  normalizePhoneNumber,
  parsePermissions,
  PRIMARY_ADMIN_E164,
  runExpressIntegrationsHealthCheck,
  sendAdminAlertEmail,
  sendResendEmail,
  sha256Hex,
  signSessionToken,
  SlidingWindowRateLimiter,
  validatePasswordStrength,
  verifyPassword,
  verifySessionToken,
} from './server/security';
import {
  AdmissionStatusValue,
  AuthAccountRow,
  EriServerStore,
  ServerBranchId,
  ServerBranchScope,
  ServerRole,
} from './server/store';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

export interface AuthenticatedContext {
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

interface AuthedRequest extends Request {
  authUser?: DecodedIdToken;
  authCtx?: AuthenticatedContext;
}

export function verifyRazorpayHmac(payload: string, signature: string, secret: string): boolean {
  if (!payload || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const sigBuf = Buffer.from(signature, 'utf8');
  if (expectedBuf.length !== sigBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, sigBuf);
}

function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function isOriginAllowedForCookieMutation(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    return Boolean(hostHeader && parsed.host === hostHeader);
  } catch {
    return false;
  }
}

function timingSafeMatchString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length > 0 && bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function ensureHttpsForPasswordAuth(req: Request, res: Response): boolean {
  const xfProtoRaw = req.headers['x-forwarded-proto'];
  const xfProto = Array.isArray(xfProtoRaw) ? xfProtoRaw[0] : xfProtoRaw;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(':')[0]
    .toLowerCase();
  const isLocalHost =
    hostHeader === 'localhost' || hostHeader === '127.0.0.1' || hostHeader === '[::1]' || hostHeader === '::1';
  if (xfProto === 'http' && !isLocalHost) {
    res.status(403).json({ error: 'Passwords must be submitted over HTTPS.' });
    return false;
  }
  if (!isLocalHost && process.env.NODE_ENV === 'production' && !req.secure && xfProto !== 'https') {
    res.status(403).json({ error: 'Passwords must be submitted over HTTPS.' });
    return false;
  }
  return true;
}

function toSafeBranch(raw: string | undefined): ServerBranchId {
  const val = String(raw || '').toLowerCase();
  if (val.includes('allalpatti')) return 'allalpatti';
  if (val.includes('online') || val.includes('global') || val.includes('igcse')) return 'online-global';
  return 'sobhan';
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

function setSessionCookie(res: Response, req: Request, token: string, csrfToken = generateCsrfToken()): string {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const ttlSec = Math.max(1, Math.min(168, Number(process.env.SESSION_TTL_HOURS || 24))) * 3600;
  const suffix = isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  res.setHeader('Set-Cookie', [
    `eri_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${ttlSec}; ${suffix}`,
    `eri_csrf=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=${ttlSec}; ${suffix}`,
  ]);
  return csrfToken;
}

function setCsrfOnlyCookie(res: Response, req: Request, csrfToken = generateCsrfToken()): string {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const ttlSec = Math.max(1, Math.min(168, Number(process.env.SESSION_TTL_HOURS || 24))) * 3600;
  const suffix = isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  res.setHeader('Set-Cookie', `eri_csrf=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=${ttlSec}; ${suffix}`);
  return csrfToken;
}

function clearSessionCookie(res: Response, req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const suffix = isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  res.setHeader('Set-Cookie', [
    `eri_session=; Path=/; HttpOnly; Max-Age=0; ${suffix}`,
    `eri_csrf=; Path=/; Max-Age=0; ${suffix}`,
  ]);
}

function isSafePublicUrlOrAssetPath(raw: string): boolean {
  const val = raw.trim();
  if (!val) return true;
  if (val.startsWith('/assets/') || val.startsWith('/uploads/')) {
    return !val.includes('..');
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function saveUploadedPosterImage(dataUrl: string): string {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Only PNG, JPEG, or WEBP base64 image uploads are permitted.');
  }
  const mime = match[1];
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.byteLength === 0 || buf.byteLength > 4 * 1024 * 1024) {
    throw new Error('Uploaded image must be between 1 byte and 4 MB.');
  }
  const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const filename = `eri_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const targetPath = path.resolve(uploadDir, filename);
  if (!targetPath.startsWith(uploadDir + path.sep)) {
    throw new Error('Invalid upload target path.');
  }
  fs.writeFileSync(targetPath, buf);
  return `/uploads/${filename}`;
}

export function createServerApp(options?: { dbPath?: string }) {
  const app = express();
  const store = new EriServerStore(options?.dbPath);
  const limiter = new SlidingWindowRateLimiter();
  const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  // Raw body capture for Razorpay webhook signature verification (even while disabled in Phase 2)
  app.use('/api/payments/razorpay/webhook', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use(express.json({ limit: '16mb' }));
  app.use('/uploads', express.static(uploadDir));

  const checkRateLimit = (req: Request, res: Response, scope: string, max: number, windowMs: number): boolean => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const result = limiter.check(`${scope}:${ip}`, max, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please try again in ${result.retryAfterSec} seconds.`,
        retryAfterSec: result.retryAfterSec,
      });
      return false;
    }
    return true;
  };

  async function resolveRequestAuth(req: AuthedRequest): Promise<{
    ok: boolean;
    status: number;
    error?: string;
    ctx?: AuthenticatedContext;
    decoded?: DecodedIdToken;
  }> {
    const authHeader = req.headers.authorization || '';
    let token = '';
    let usedCookie = false;

    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else {
      const cookieTok = parseCookie(req.headers.cookie, 'eri_session');
      if (cookieTok) {
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          if (!isOriginAllowedForCookieMutation(req)) {
            return { ok: false, status: 403, error: 'Cross-origin cookie mutation rejected.' };
          }
          const csrfCookie = parseCookie(req.headers.cookie, 'eri_csrf') || '';
          const csrfHeader = String(req.headers['x-csrf-token'] || '');
          if (csrfCookie.length < 16 || !timingSafeMatchString(csrfCookie, csrfHeader)) {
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

    // 1. Check server-issued ERI session token
    const sessionPayload = verifySessionToken(token);
    if (sessionPayload) {
      const account = store.getAccountByUid(sessionPayload.uid);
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

    // 2. Verify Firebase ID Token (Google / Email Link providers; phone OTP disabled)
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      if (!decoded.email_verified) {
        return { ok: false, status: 403, error: 'Verified email authentication required.' };
      }

      const existingAcc =
        store.getAccountByUid(decoded.uid) ||
        (decoded.email ? store.getAccountByEmail(decoded.email) : null);

      if (existingAcc && (existingAcc.account_status === 'suspended' || existingAcc.admission_status === 'Inactive')) {
        return { ok: false, status: 403, error: 'Account is suspended or inactive.' };
      }

      const isBootstrapAdmin =
        Boolean(decoded.email_verified) && decoded.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;

      const resolvedRole: ServerRole = isBootstrapAdmin
        ? 'admin'
        : existingAcc?.role || 'student';
      const resolvedBranchId: ServerBranchId = existingAcc?.branch_id || 'sobhan';
      const resolvedBranchScope: ServerBranchScope = isBootstrapAdmin
        ? 'all'
        : existingAcc?.branch_scope || 'none';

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

  async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization || '';
    const cookieTok = parseCookie(req.headers.cookie, 'eri_session');
    if (!authHeader.startsWith('Bearer ') && !cookieTok) {
      return res.status(401).json({ error: 'Missing Bearer authentication token or session cookie.' });
    }
    const resolved = await resolveRequestAuth(req);
    if (!resolved.ok || !resolved.ctx) {
      return res.status(resolved.status).json({ error: resolved.error || 'Unauthorized' });
    }
    req.authUser = resolved.decoded;
    req.authCtx = resolved.ctx;
    return next();
  }

  async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
    await requireAuth(req, res, () => {
      if (req.authCtx?.role !== 'admin') {
        return res.status(403).json({ error: 'Administrator privileges required.' });
      }
      return next();
    });
  }

  async function requireStaffOrAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
    await requireAuth(req, res, () => {
      if (req.authCtx?.role !== 'admin' && req.authCtx?.role !== 'teacher') {
        return res.status(403).json({ error: 'Staff or Administrator privileges required.' });
      }
      return next();
    });
  }

  function hasPermission(ctx: AuthenticatedContext | undefined, permission: string): boolean {
    if (!ctx) return false;
    if (ctx.role === 'admin' || ctx.permissions.includes('*')) return true;
    return ctx.permissions.includes(permission);
  }

  // =========================================================================
  // HEALTH & INTEGRATION STATUS
  // =========================================================================

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'eri-edtech-api',
      firebaseProjectId: firebaseConfig.projectId,
    });
  });

  app.get('/api/integrations/status', requireStaffOrAdmin, (_req, res) => {
    const razorpayEnabled = process.env.RAZORPAY_ENABLED === 'true';
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      razorpayConfigured: Boolean(
        razorpayEnabled && process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
      ),
      razorpayEnabled,
      razorpayWebhookConfigured: Boolean(razorpayEnabled && process.env.RAZORPAY_WEBHOOK_SECRET?.trim()),
      whatsappConfigured: Boolean(
        process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
      ),
      livekitConfigured: Boolean(
        process.env.LIVEKIT_URL?.trim() &&
          process.env.LIVEKIT_API_KEY?.trim() &&
          process.env.LIVEKIT_API_SECRET?.trim()
      ),
      smsOtpConfigured: false,
      smsProviderName: 'none',
      internationalSmsEnabled: false,
      emailNotificationsConfigured: isEmailNotificationConfigured(),
      firebasePhoneClientEnabled: false,
    });
  });

  app.get('/api/admin/integrations/health', requireAdmin, async (req: AuthedRequest, res) => {
    const probeLive = req.query.live === 'true';
    const report = await runExpressIntegrationsHealthCheck({
      probeLive,
      firebaseProjectId: firebaseConfig.projectId,
      checkDatabase: () => {
        const t0 = Date.now();
        try {
          const row = store.db.prepare('SELECT COUNT(*) AS cnt FROM auth_accounts').get() as { cnt: number };
          return {
            ok: true,
            detail: `SQLite query succeeded (${Number(row?.cnt || 0)} auth account(s)).`,
            latencyMs: Date.now() - t0,
          };
        } catch (err) {
          return {
            ok: false,
            detail: err instanceof Error ? err.message : 'SQLite query failed',
            latencyMs: Date.now() - t0,
          };
        }
      },
    });
    return res.json(report);
  });

  app.post('/api/admin/integrations/health/probe', requireAdmin, async (req: AuthedRequest, res) => {
    const report = await runExpressIntegrationsHealthCheck({
      probeLive: true,
      firebaseProjectId: firebaseConfig.projectId,
      checkDatabase: () => {
        const t0 = Date.now();
        try {
          const row = store.db.prepare('SELECT COUNT(*) AS cnt FROM auth_accounts').get() as { cnt: number };
          return {
            ok: true,
            detail: `SQLite query succeeded (${Number(row?.cnt || 0)} auth account(s)).`,
            latencyMs: Date.now() - t0,
          };
        } catch (err) {
          return {
            ok: false,
            detail: err instanceof Error ? err.message : 'SQLite query failed',
            latencyMs: Date.now() - t0,
          };
        }
      },
    });
    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'ADMIN_INTEGRATION_HEALTH_PROBE',
      targetPath: 'admin/integrations/health',
      branchId: 'all',
      details: `Overall: ${report.overall}`,
    });
    return res.json(report);
  });

  app.post('/api/admin/email/test', requireAdmin, async (req: AuthedRequest, res) => {
    const recipient = process.env.ADMIN_ALERT_EMAIL?.trim();
    if (!isEmailNotificationConfigured() || !recipient) {
      return res.status(503).json({
        error: 'Resend email alerts are not fully configured (RESEND_API_KEY, NOTIFY_FROM_EMAIL, ADMIN_ALERT_EMAIL).',
      });
    }
    const result = await sendResendEmail({
      to: [recipient],
      subject: '[ERI] Integration Health Verification Email',
      text: `Verified Resend delivery from Education Revolution Institute backend at ${new Date().toISOString()}. Triggered by ${req.authCtx!.uid}.`,
    });
    if (result.status !== 'sent' || !result.id) {
      return res.status(502).json({
        sent: false,
        error: result.error || 'Resend rejected the test email.',
      });
    }
    return res.json({ sent: true, messageId: result.id });
  });

  // Public safe capability probe for Registration / Login screens (no secrets exposed)
  app.get('/api/auth/capabilities', (_req, res) => {
    const razorpayEnabled = Boolean(
      process.env.RAZORPAY_ENABLED === 'true' &&
        process.env.RAZORPAY_KEY_ID?.trim() &&
        process.env.RAZORPAY_KEY_SECRET?.trim()
    );
    res.json({
      firebasePhoneClientEnabled: false,
      smsOtpConfigured: false,
      smsProviderName: 'none',
      internationalSmsEnabled: false,
      allowedSmsCountries: [],
      otpAuthDisabled: true,
      adminAssistedResetEnabled: true,
      emailVerificationEnabled: true,
      emailNotificationsConfigured: isEmailNotificationConfigured(),
      razorpayEnabled,
      livekitEnabled: Boolean(
        process.env.LIVEKIT_URL?.trim() &&
          process.env.LIVEKIT_API_KEY?.trim() &&
          process.env.LIVEKIT_API_SECRET?.trim()
      ),
    });
  });

  app.get('/api/auth/csrf', (req, res) => {
    const existing = parseCookie(req.headers.cookie, 'eri_csrf');
    const token = existing && existing.length >= 16 ? existing : setCsrfOnlyCookie(res, req);
    return res.json({ csrfToken: token });
  });

  app.get('/api/auth/session', async (req: AuthedRequest, res) => {
    const resolved = await resolveRequestAuth(req);
    if (!resolved.ok || !resolved.ctx) {
      return res.status(401).json({ authenticated: false, error: resolved.error });
    }
    const acc = store.getAccountByUid(resolved.ctx.uid);
    return res.json({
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
  });

  app.post('/api/auth/logout', async (req: AuthedRequest, res) => {
    const resolved = await resolveRequestAuth(req);
    if (resolved.ok && resolved.ctx && req.body?.revokeAll === true) {
      store.db
        .prepare('UPDATE auth_accounts SET token_version = token_version + 1, updated_at = ? WHERE uid = ?')
        .run(store.nowIso(), resolved.ctx.uid);
    }
    clearSessionCookie(res, req);
    return res.json({ loggedOut: true });
  });

  // =========================================================================
  // MODULE 1: ADMIN AUTHENTICATION (+91 7319785754 SUPER ADMIN)
  // =========================================================================

  app.get('/api/auth/admin/status', (_req, res) => {
    const initialized = store.hasInitializedAdmin(PRIMARY_ADMIN_E164);
    res.json({
      initialized,
      countryCode: '+91',
      maskedMobile: maskPhoneNumber(PRIMARY_ADMIN_E164),
    });
  });

  app.post('/api/auth/admin/setup', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'admin_setup', 5, 15 * 60 * 1000)) return;
    try {
      const { phoneNumber, countryCode = '+91', fullName = 'ERI Super Administrator', password, confirmPassword } =
        req.body as {
          phoneNumber?: string;
          countryCode?: string;
          fullName?: string;
          password?: string;
          confirmPassword?: string;
        };

      const normalized = normalizePhoneNumber(countryCode, String(phoneNumber || ''));
      if (normalized.e164 !== PRIMARY_ADMIN_E164) {
        return res.status(403).json({
          error: 'Public admin registration is disabled. Initial setup is restricted to the authorized Super Admin number.',
        });
      }
      if (store.hasInitializedAdmin(PRIMARY_ADMIN_E164)) {
        return res.status(409).json({
          error: 'Super Admin account is already initialized. Please sign in.',
        });
      }
      if (!password || password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and Confirm Password must match.' });
      }
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return res.status(400).json({ error: strength.message });
      }

      const hash = await hashPassword(password);
      const now = store.nowIso();
      const uid = 'admin_super_7319785754';
      const cleanName = String(fullName || 'ERI Super Administrator').trim().slice(0, 120);

      store.db
        .prepare(
          `INSERT INTO auth_accounts (
            uid, student_id, full_name, phone_e164, country_code, email, password_hash,
            role, permissions_json, branch_id, branch_scope, curriculum, registration_method,
            phone_verified, email_verified, admission_status, account_status, token_version, password_updated_at, created_at, updated_at
          ) VALUES (?, NULL, ?, ?, '+91', ?, ?, 'admin', '["*"]', 'sobhan', 'all', 'cbse', 'admin_bootstrap', 1, 1, 'Admitted', 'active', 1, ?, ?, ?)`
        )
        .run(uid, cleanName, PRIMARY_ADMIN_E164, BOOTSTRAP_ADMIN_EMAIL, hash, now, now, now);

      store.writeAuditLog({
        actorUid: uid,
        actorRole: 'admin',
        action: 'SUPER_ADMIN_INITIAL_SETUP',
        targetPath: `admins/${uid}`,
        branchId: 'all',
        details: 'Primary Super Admin (+91 ******5754) created initial Argon2id credentials.',
      });

      const token = signSessionToken({
        uid,
        role: 'admin',
        branchId: 'sobhan',
        branchScope: 'all',
        tokenVersion: 1,
      });
      const csrfToken = setSessionCookie(res, req, token);

      const acc = store.getAccountByUid(uid)!;
      return res.status(201).json({
        token,
        csrfToken,
        user: sanitizeAccount(acc),
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Admin setup failed.' });
    }
  });

  app.post('/api/auth/admin/login', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'admin_login', 10, 15 * 60 * 1000)) return;
    try {
      const { phoneNumber, countryCode = '+91', password } = req.body as {
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      };
      if (!phoneNumber || !password) {
        return res.status(400).json({ error: 'Mobile number and password are required.' });
      }
      const normalized = normalizePhoneNumber(countryCode, phoneNumber);
      const account = store.getAccountByPhone(normalized.e164);

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: `Account temporarily locked due to multiple failed attempts. Try again in ${retryAfterSec} seconds.`,
          retryAfterSec,
        });
      }

      if (!account || account.role !== 'admin' || !account.password_hash) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }
      const valid = await verifyPassword(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        store.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        store.writeAuditLog({
          actorUid: account.uid,
          actorRole: 'admin',
          action: 'ADMIN_LOGIN_FAILED',
          targetPath: `admins/${account.uid}`,
          branchId: account.branch_scope,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return res.status(401).json({ error: 'Invalid credentials.' });
      }
      if (account.account_status === 'suspended') {
        return res.status(403).json({ error: 'Administrator account is suspended.' });
      }

      store.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPassword(password);
        store.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = store.getAccountByUid(account.uid)!;
      const token = signSessionToken({
        uid: freshAccount.uid,
        role: 'admin',
        branchId: freshAccount.branch_id,
        branchScope: freshAccount.branch_scope,
        tokenVersion: freshAccount.token_version,
      });
      const csrfToken = setSessionCookie(res, req, token);
      store.writeAuditLog({
        actorUid: freshAccount.uid,
        actorRole: 'admin',
        action: 'ADMIN_LOGIN_SUCCESS',
        targetPath: `admins/${freshAccount.uid}`,
        branchId: freshAccount.branch_scope,
      });

      return res.json({ token, csrfToken, user: sanitizeAccount(freshAccount) });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid login request.' });
    }
  });

  // Legacy OTP authentication & OTP-based recovery routes are permanently disabled (410 Gone)
  const handleOtpDisabled = (_req: Request, res: Response) =>
    res.status(410).json({
      error:
        'OTP authentication and SMS/email OTP recovery are permanently disabled by institute security policy. Use password sign-in or Admin-Assisted Password Recovery (/api/auth/password-reset/request).',
      otpAuthDisabled: true,
    });

  app.post('/api/auth/admin/forgot-password', handleOtpDisabled);
  app.post('/api/auth/admin/reset-password', handleOtpDisabled);
  app.post('/api/auth/student/send-otp', handleOtpDisabled);
  app.post('/api/auth/student/verify-otp', handleOtpDisabled);
  app.post('/api/auth/student/forgot-password', handleOtpDisabled);
  app.post('/api/auth/student/reset-password', handleOtpDisabled);

  // =========================================================================
  // TEACHER LOGIN (EMAIL OR MOBILE + SELF-CHOSEN ARGON2ID PASSWORD)
  // =========================================================================

  app.post('/api/auth/teacher/login', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'teacher_login', 15, 15 * 60 * 1000)) return;
    try {
      const { identifier, email, phoneNumber, countryCode = '+91', password } = req.body as {
        identifier?: string;
        email?: string;
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      };
      const rawId = String(identifier || email || phoneNumber || '').trim();
      if (!rawId || !password) {
        return res.status(400).json({ error: 'Faculty email or mobile number and password are required.' });
      }

      let account: AuthAccountRow | null = null;
      if (rawId.includes('@')) {
        account = store.getAccountByEmail(rawId.toLowerCase());
      } else {
        try {
          const normalized = normalizePhoneNumber(countryCode, rawId);
          account = store.getAccountByPhone(normalized.e164);
        } catch {
          return res.status(401).json({ error: 'Invalid faculty credentials.' });
        }
      }

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: `Account temporarily locked due to multiple failed attempts. Try again in ${retryAfterSec} seconds.`,
          retryAfterSec,
        });
      }

      if (!account || account.role !== 'teacher') {
        return res.status(401).json({ error: 'Invalid faculty credentials.' });
      }
      if (!account.password_hash) {
        return res.status(403).json({
          error: 'Password setup pending. Open the one-time onboarding link provided by your administrator to set your password.',
        });
      }

      const valid = await verifyPassword(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        store.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        store.writeAuditLog({
          actorUid: account.uid,
          actorRole: 'teacher',
          action: 'TEACHER_LOGIN_FAILED',
          targetPath: `teachers/${account.uid}`,
          branchId: account.branch_id,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return res.status(401).json({ error: 'Invalid faculty credentials.' });
      }

      if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
        return res.status(403).json({ error: 'Teacher account is suspended or inactive.' });
      }

      store.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPassword(password);
        store.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = store.getAccountByUid(account.uid)!;
      const token = signSessionToken({
        uid: freshAccount.uid,
        role: 'teacher',
        branchId: freshAccount.branch_id,
        branchScope: freshAccount.branch_scope,
        tokenVersion: freshAccount.token_version,
      });
      const csrfToken = setSessionCookie(res, req, token);
      store.writeAuditLog({
        actorUid: freshAccount.uid,
        actorRole: 'teacher',
        action: 'TEACHER_LOGIN_SUCCESS',
        targetPath: `teachers/${freshAccount.uid}`,
        branchId: freshAccount.branch_id,
      });

      return res.json({ token, csrfToken, user: sanitizeAccount(freshAccount) });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to sign in.' });
    }
  });

  // =========================================================================
  // MODULE 2: DIRECT INDIAN STUDENT REGISTRATION & LOGIN (NO OTP)
  // =========================================================================

  app.post('/api/auth/student/register', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'student_register', 8, 15 * 60 * 1000)) return;
    try {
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
      } = req.body as {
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
      };

      if (!fullName?.trim() || !guardianName?.trim() || !classId?.trim() || !subject?.trim()) {
        return res.status(400).json({
          error: 'Full name, guardian name, class, and subject/course are required.',
        });
      }
      const normalized = normalizePhoneNumber(countryCode, String(phoneNumber || ''));
      if (!password || password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and Confirm Password must match.' });
      }
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return res.status(400).json({ error: strength.message });
      }

      if (store.getAccountByPhone(normalized.e164)) {
        return res.status(409).json({
          error: 'An account with this mobile number is already registered. Please sign in instead.',
        });
      }
      if (email?.trim() && store.getAccountByEmail(email.trim())) {
        return res.status(409).json({ error: 'This email address is already linked to an existing account.' });
      }

      const hash = await hashPassword(password);
      const uid = store.generateId('stu_u');
      const studentId = store.generateStudentId();
      const applicationId = store.generateId('app');
      const assignedBranch = toSafeBranch(branchId);
      const now = store.nowIso();
      const cleanName = fullName.trim().slice(0, 120);
      const cleanEmail = email?.trim() ? email.trim().toLowerCase().slice(0, 160) : null;
      const cleanClass = classId.trim().slice(0, 40);
      const cleanSubject = subject.trim().slice(0, 100);
      const cleanSession = String(academicSession || '2026-27').slice(0, 32);
      const permsJson = JSON.stringify(getDefaultPermissionsForRole('student'));

      store.db.exec('BEGIN');
      try {
        store.db
          .prepare(
            `INSERT INTO auth_accounts (
              uid, student_id, full_name, phone_e164, country_code, email, password_hash,
              role, permissions_json, branch_id, branch_scope, curriculum, class_id, subject, batch_id,
              academic_session, guardian_name, country, registration_method,
              phone_verified, email_verified, admission_status, account_status, token_version, password_updated_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'student', ?, ?, 'none', 'cbse', ?, ?, 'Pending Batch', ?, ?, 'India', 'direct_password', 0, 0, 'Pending Approval', 'active', 1, ?, ?, ?)`
          )
          .run(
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
          );

        store.db
          .prepare(
            `INSERT INTO admission_applications (
              application_id, student_id, uid, full_name, phone_e164, country_code, email,
              guardian_name, class_id, subject, branch_id, batch_id, academic_session,
              learning_mode, registration_method, phone_verified, email_verified, admission_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Batch', ?, 'Offline / Hybrid', 'direct_password', 0, 0, 'Pending Approval', ?, ?)`
          )
          .run(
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
          );

        store.db
          .prepare(
            `INSERT INTO students (
              student_id, uid, roll_no, full_name, phone_e164, country_code, email, guardian_name,
              class_id, subject, branch_id, batch_id, academic_session, curriculum,
              registration_method, phone_verified, email_verified, admission_status, account_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Batch', ?, 'cbse', 'direct_password', 0, 0, 'Pending Approval', 'active', ?, ?)`
          )
          .run(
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
          );
        store.db.exec('COMMIT');
      } catch (txErr) {
        store.db.exec('ROLLBACK');
        throw txErr;
      }

      const emailStatus = await sendAdminAlertEmail({
        subject: `[ERI] New Indian Student Registration: ${cleanName} (${assignedBranch})`,
        text: `Student: ${cleanName}\nMobile: ${normalized.e164}\nClass: ${cleanClass} (${cleanSubject})\nBranch: ${assignedBranch}\nStatus: Pending Approval`,
      });

      store.createNotificationIdempotent({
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

      store.writeAuditLog({
        actorUid: uid,
        actorRole: 'student',
        action: 'INDIAN_STUDENT_REGISTERED',
        targetPath: `students/${studentId}`,
        branchId: assignedBranch,
        details: `Direct password registration completed (${cleanClass}).`,
      });

      const token = signSessionToken({
        uid,
        role: 'student',
        branchId: assignedBranch,
        branchScope: 'none',
        tokenVersion: 1,
      });
      const csrfToken = setSessionCookie(res, req, token);

      const account = store.getAccountByUid(uid)!;
      return res.status(201).json({
        token,
        csrfToken,
        studentId,
        applicationId,
        user: sanitizeAccount(account),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Student registration failed.';
      return res.status(msg.includes('already') ? 409 : 400).json({ error: msg });
    }
  });

  app.post('/api/auth/student/login', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'student_login', 15, 15 * 60 * 1000)) return;
    try {
      const { phoneNumber, countryCode = '+91', password } = req.body as {
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      };
      if (!phoneNumber || !password) {
        return res.status(400).json({ error: 'Registered mobile number and password are required.' });
      }
      const normalized = normalizePhoneNumber(countryCode, phoneNumber);
      const account = store.getAccountByPhone(normalized.e164);

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: `Too many failed sign-in attempts. Please wait ${retryAfterSec} seconds before retrying.`,
          retryAfterSec,
        });
      }

      if (!account || (account.role !== 'student' && account.role !== 'international_student') || !account.password_hash) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const valid = await verifyPassword(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        store.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        store.writeAuditLog({
          actorUid: account.uid,
          actorRole: account.role,
          action: 'STUDENT_LOGIN_FAILED',
          targetPath: `users/${account.uid}`,
          branchId: account.branch_id,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
        return res.status(403).json({
          error: 'Your student account is suspended or inactive. Contact Sobhan/Allalpatti administration.',
        });
      }
      if (account.admission_status === 'Rejected') {
        return res.status(403).json({
          error: 'Your admission application was marked Rejected. Contact the institute office for review.',
        });
      }

      store.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPassword(password);
        store.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = store.getAccountByUid(account.uid)!;
      const token = signSessionToken({
        uid: freshAccount.uid,
        role: freshAccount.role,
        branchId: freshAccount.branch_id,
        branchScope: 'none',
        tokenVersion: freshAccount.token_version,
      });
      const csrfToken = setSessionCookie(res, req, token);

      store.writeAuditLog({
        actorUid: freshAccount.uid,
        actorRole: freshAccount.role,
        action: 'STUDENT_LOGIN_MOBILE',
        targetPath: `users/${freshAccount.uid}`,
        branchId: freshAccount.branch_id,
      });

      return res.json({ token, csrfToken, user: sanitizeAccount(freshAccount) });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to sign in.' });
    }
  });

  // =========================================================================
  // SELF PASSWORD CHANGE & ADMIN-ASSISTED RECOVERY (ZERO PASSWORD VISIBILITY)
  // =========================================================================

  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'change_password', 10, 15 * 60 * 1000)) return;
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
        confirmPassword?: string;
      };
      if (!currentPassword || !newPassword || !confirmPassword) {
        return res.status(400).json({ error: 'Current password, new password, and confirmation are required.' });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New password and confirmation must match.' });
      }
      if (currentPassword === newPassword) {
        return res.status(400).json({ error: 'New password must be different from your current password.' });
      }
      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        return res.status(400).json({ error: strength.message });
      }

      const account = store.getAccountByUid(req.authCtx!.uid);
      if (!account || !account.password_hash) {
        return res.status(400).json({
          error: 'This account uses Google Sign-In or has not created a local password yet.',
        });
      }

      const matches = await verifyPassword(currentPassword, account.password_hash);
      if (!matches) {
        store.writeAuditLog({
          actorUid: account.uid,
          actorRole: account.role,
          action: 'PASSWORD_CHANGE_FAILED',
          targetPath: `users/${account.uid}`,
          branchId: account.branch_id,
          details: 'Current password verification failed.',
        });
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }

      const newHash = await hashPassword(newPassword);
      const now = store.nowIso();
      const nextVersion = account.token_version + 1;
      store.db
        .prepare(
          `UPDATE auth_accounts
           SET password_hash = ?, password_updated_at = ?, failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL, token_version = ?, updated_at = ?
           WHERE uid = ?`
        )
        .run(newHash, now, nextVersion, now, account.uid);

      const newToken = signSessionToken({
        uid: account.uid,
        role: account.role,
        branchId: account.branch_id,
        branchScope: account.branch_scope,
        tokenVersion: nextVersion,
      });
      const csrfToken = setSessionCookie(res, req, newToken);

      store.writeAuditLog({
        actorUid: account.uid,
        actorRole: account.role,
        action: 'PASSWORD_CHANGED',
        targetPath: `users/${account.uid}`,
        branchId: account.branch_id,
        details: 'Password changed by owner; prior sessions revoked.',
      });

      const updatedAcc = store.getAccountByUid(account.uid)!;
      return res.json({
        updated: true,
        sessionsRevoked: true,
        token: newToken,
        csrfToken,
        user: sanitizeAccount(updatedAcc),
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update password.' });
    }
  });

  app.post('/api/auth/password-reset/request', async (req, res) => {
    if (!checkRateLimit(req, res, 'pwr_request', 5, 15 * 60 * 1000)) return;
    try {
      const { identifier, countryCode = '+91', note = '' } = req.body as {
        identifier?: string;
        countryCode?: string;
        note?: string;
      };
      const raw = String(identifier || '').trim();
      if (!raw || raw.length < 3) {
        return res.status(400).json({ error: 'Enter your registered mobile number, email address, or Student ID.' });
      }

      let target: AuthAccountRow | null = null;
      if (raw.includes('@')) {
        target = store.getAccountByEmail(raw.toLowerCase());
      } else if (/^ERI-/i.test(raw)) {
        target =
          (store.db
            .prepare('SELECT * FROM auth_accounts WHERE LOWER(student_id) = LOWER(?)')
            .get(raw) as unknown as AuthAccountRow) || null;
      } else {
        try {
          const normalized = normalizePhoneNumber(countryCode, raw);
          target = store.getAccountByPhone(normalized.e164);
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
        const resetReq = store.createPasswordResetRequest({
          targetUid: target.uid,
          requestedRole: target.role,
          identifierSubmitted: raw.slice(0, 160),
          verificationNote: cleanNote,
          status: 'pending',
        });

        await sendAdminAlertEmail({
          subject: `[ERI] Password Recovery Approval Requested: ${target.full_name}`,
          text: `User: ${target.full_name} (${target.role})\nBranch: ${target.branch_id}\nRequest ID: ${resetReq.request_id}\nVerify identity in the Admin Dashboard before issuing a single-use setup link.`,
        });

        store.createNotificationIdempotent({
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

        store.writeAuditLog({
          actorUid: target.uid,
          actorRole: target.role,
          action: 'PASSWORD_RESET_REQUESTED',
          targetPath: `passwordResetRequests/${resetReq.request_id}`,
          branchId: target.branch_id,
          details: 'Admin verification requested for password recovery.',
        });
      }

      // Strictly non-enumerating 200 response
      return res.json({
        submitted: true,
        message:
          'If this account is eligible for portal recovery, your request has been sent to the institute administrator for identity verification.',
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit recovery request.' });
    }
  });

  app.post('/api/auth/password-reset/complete', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'pwr_complete', 10, 15 * 60 * 1000)) return;
    try {
      const { resetToken, newPassword, confirmPassword } = req.body as {
        resetToken?: string;
        newPassword?: string;
        confirmPassword?: string;
      };
      if (!resetToken?.trim()) {
        return res.status(400).json({ error: 'A single-use approval token is required.' });
      }
      if (!newPassword || newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New password and confirmation must match.' });
      }
      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        return res.status(400).json({ error: strength.message });
      }

      const tokenHash = sha256Hex(resetToken.trim());
      const resetReq = store.getPasswordResetRequestByTokenHash(tokenHash);
      if (!resetReq || !resetReq.token_expires_at || Date.now() > resetReq.token_expires_at) {
        return res.status(400).json({
          error: 'Recovery link or token is invalid, expired, or has already been used.',
        });
      }

      const account = store.getAccountByUid(resetReq.target_uid);
      if (
        !account ||
        account.role === 'admin' ||
        account.account_status === 'suspended' ||
        account.admission_status === 'Inactive' ||
        account.admission_status === 'Rejected'
      ) {
        return res.status(403).json({ error: 'This account is not eligible for token-based password reset.' });
      }

      const newHash = await hashPassword(newPassword);
      const now = store.nowIso();

      store.db.exec('BEGIN');
      try {
        store.db
          .prepare(
            `UPDATE auth_accounts
             SET password_hash = ?, password_updated_at = ?, failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL, token_version = token_version + 1, updated_at = ?
             WHERE uid = ?`
          )
          .run(newHash, now, now, account.uid);
        store.completePasswordResetRequest(resetReq.request_id);
        store.db.exec('COMMIT');
      } catch (txErr) {
        store.db.exec('ROLLBACK');
        throw txErr;
      }

      clearSessionCookie(res, req);
      store.writeAuditLog({
        actorUid: account.uid,
        actorRole: account.role,
        action: 'PASSWORD_RESET_COMPLETED',
        targetPath: `users/${account.uid}`,
        branchId: account.branch_id,
        details: `Completed reset request ${resetReq.request_id}; prior sessions revoked.`,
      });

      return res.json({
        reset: true,
        sessionsRevoked: true,
        role: account.role,
        message: 'Your new password has been saved securely and all prior sessions were revoked. You can now sign in.',
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to complete password reset.' });
    }
  });

  // =========================================================================
  // MODULE 3: INTERNATIONAL STUDENT REGISTRATION & LOGIN (NO OTP)
  // =========================================================================

  app.post('/api/auth/international/register', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'intl_register', 8, 15 * 60 * 1000)) return;
    try {
      const {
        method,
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
      } = req.body as {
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
      };

      if (!fullName?.trim() || !classId?.trim() || !subject?.trim()) {
        return res.status(400).json({ error: 'Full name, course/class, and subject are required.' });
      }
      if (!password || password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and Confirm Password must match.' });
      }
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return res.status(400).json({ error: strength.message });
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
      const regMethod = method === 'international_mobile' ? 'international_mobile' : 'international_email';

      if (regMethod === 'international_email') {
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return res.status(400).json({ error: 'A valid email address is required.' });
        }
        if (store.getAccountByEmail(cleanEmail)) {
          return res.status(409).json({ error: 'This email address is already registered.' });
        }
        if (normalizedPhone && store.getAccountByPhone(normalizedPhone.e164)) {
          return res.status(409).json({ error: 'This mobile number is already registered.' });
        }
        if (firebaseEmailIdToken) {
          const decoded = await adminAuth.verifyIdToken(firebaseEmailIdToken);
          if (decoded.email?.toLowerCase() !== cleanEmail) {
            return res.status(400).json({ error: 'Authenticated Firebase email does not match form email.' });
          }
          uid = decoded.uid;
          emailVerified = decoded.email_verified ? 1 : 0;
        } else {
          uid = store.generateId('intl_u');
        }
      } else {
        if (!normalizedPhone) {
          return res.status(400).json({ error: 'International mobile number and country code are required.' });
        }
        if (store.getAccountByPhone(normalizedPhone.e164)) {
          return res.status(409).json({ error: 'This mobile number is already registered.' });
        }
        if (cleanEmail && store.getAccountByEmail(cleanEmail)) {
          return res.status(409).json({ error: 'This email address is already registered.' });
        }
        uid = store.generateId('intl_m');
      }

      const hash = await hashPassword(password);
      const studentId = store.generateStudentId();
      const applicationId = store.generateId('app');
      const now = store.nowIso();
      const cleanName = fullName.trim().slice(0, 120);
      const cleanClass = classId.trim().slice(0, 40);
      const cleanSubject = subject.trim().slice(0, 100);
      const curriculum = cleanClass.toLowerCase().includes('a-level') ? 'a_level' : 'igcse';
      const permsJson = JSON.stringify(getDefaultPermissionsForRole('international_student'));

      store.db.exec('BEGIN');
      try {
        store.db
          .prepare(
            `INSERT INTO auth_accounts (
              uid, student_id, full_name, phone_e164, country_code, email, password_hash,
              role, permissions_json, branch_id, branch_scope, curriculum, class_id, subject, batch_id,
              academic_session, learning_mode, country, registration_method,
              phone_verified, email_verified, admission_status, account_status, token_version, password_updated_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'international_student', ?, 'online-global', 'none', ?, ?, ?, 'IGCSE-Global', '2026-27', ?, ?, ?, ?, ?, 'Pending Approval', 'active', 1, ?, ?, ?)`
          )
          .run(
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
          );

        store.db
          .prepare(
            `INSERT INTO admission_applications (
              application_id, student_id, uid, full_name, phone_e164, country_code, email,
              class_id, subject, branch_id, batch_id, academic_session, learning_mode,
              registration_method, phone_verified, email_verified, admission_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'online-global', 'IGCSE-Global', '2026-27', ?, ?, ?, ?, 'Pending Approval', ?, ?)`
          )
          .run(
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
          );

        store.db
          .prepare(
            `INSERT INTO students (
              student_id, uid, roll_no, full_name, phone_e164, country_code, email,
              class_id, subject, branch_id, batch_id, academic_session, curriculum,
              registration_method, phone_verified, email_verified, admission_status, account_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'online-global', 'IGCSE-Global', '2026-27', ?, ?, ?, ?, 'Pending Approval', 'active', ?, ?)`
          )
          .run(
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
          );
        store.db.exec('COMMIT');
      } catch (txErr) {
        store.db.exec('ROLLBACK');
        throw txErr;
      }

      const idempKey =
        regMethod === 'international_email'
          ? `reg_intl_email_${cleanEmail}`
          : `reg_intl_phone_${normalizedPhone?.e164}`;
      const emailAlertStatus = await sendAdminAlertEmail({
        subject: `[ERI] New International Student Registration: ${cleanName} (${country})`,
        text: `Student: ${cleanName}\nCountry: ${country}\nCourse: ${cleanClass} • ${cleanSubject}\nMethod: ${regMethod}\nBranch: online-global`,
      });

      store.createNotificationIdempotent({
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

      store.writeAuditLog({
        actorUid: uid,
        actorRole: 'international_student',
        action: 'INTERNATIONAL_STUDENT_REGISTERED',
        targetPath: `students/${studentId}`,
        branchId: 'online-global',
        details: `${regMethod} registration (${country})`,
      });

      const token = signSessionToken({
        uid,
        role: 'international_student',
        branchId: 'online-global',
        branchScope: 'none',
        tokenVersion: 1,
      });
      const csrfToken = setSessionCookie(res, req, token);

      const account = store.getAccountByUid(uid)!;
      return res.status(201).json({
        token,
        csrfToken,
        studentId,
        applicationId,
        user: sanitizeAccount(account),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'International registration failed.';
      return res.status(msg.includes('already') ? 409 : 400).json({ error: msg });
    }
  });

  app.post('/api/auth/international/login', async (req, res) => {
    if (!ensureHttpsForPasswordAuth(req, res)) return;
    if (!checkRateLimit(req, res, 'intl_login', 15, 15 * 60 * 1000)) return;
    try {
      const { email, phoneNumber, countryCode = '+971', password } = req.body as {
        email?: string;
        phoneNumber?: string;
        countryCode?: string;
        password?: string;
      };
      if (!password) {
        return res.status(400).json({ error: 'Password is required.' });
      }
      let account: AuthAccountRow | null = null;
      if (email?.trim()) {
        account = store.getAccountByEmail(email.trim());
      } else if (phoneNumber?.trim()) {
        const normalized = normalizePhoneNumber(countryCode, phoneNumber);
        account = store.getAccountByPhone(normalized.e164);
      } else {
        return res.status(400).json({ error: 'Enter your registered email or international mobile number.' });
      }

      if (account && account.locked_until && account.locked_until > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((account.locked_until - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: `Too many failed sign-in attempts. Please wait ${retryAfterSec} seconds before retrying.`,
          retryAfterSec,
        });
      }

      if (!account || account.role !== 'international_student' || !account.password_hash) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const valid = await verifyPassword(password, account.password_hash);
      if (!valid) {
        const nextAttempts = (account.failed_login_attempts || 0) + 1;
        const lockMs = computeLockoutDurationMs(nextAttempts);
        store.recordFailedLogin(account.uid, nextAttempts, lockMs > 0 ? Date.now() + lockMs : null);
        store.writeAuditLog({
          actorUid: account.uid,
          actorRole: account.role,
          action: 'INTERNATIONAL_LOGIN_FAILED',
          targetPath: `users/${account.uid}`,
          branchId: account.branch_id,
          details: `Invalid password attempt (${nextAttempts}).`,
        });
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      if (account.account_status === 'suspended' || account.admission_status === 'Inactive') {
        return res.status(403).json({ error: 'Account is suspended or inactive.' });
      }
      if (account.admission_status === 'Rejected') {
        return res.status(403).json({
          error: 'Your admission application was marked Rejected. Contact the institute office for review.',
        });
      }

      store.clearFailedLogins(account.uid);
      if (needsPasswordRehash(account.password_hash)) {
        const upgraded = await hashPassword(password);
        store.upgradePasswordHash(account.uid, upgraded);
      }

      const freshAccount = store.getAccountByUid(account.uid)!;
      const token = signSessionToken({
        uid: freshAccount.uid,
        role: freshAccount.role,
        branchId: freshAccount.branch_id,
        branchScope: 'none',
        tokenVersion: freshAccount.token_version,
      });
      const csrfToken = setSessionCookie(res, req, token);

      return res.json({ token, csrfToken, user: sanitizeAccount(freshAccount) });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'International login failed.' });
    }
  });

  // =========================================================================
  // MODULE 4: STUDENT SELF-SCOPED PROFILE (NEVER EXPOSES OTHER STUDENTS)
  // =========================================================================

  app.get('/api/student/me', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authCtx!.uid;
    const acc = store.getAccountByUid(uid);
    const studentRow = store.db.prepare('SELECT * FROM students WHERE uid = ?').get(uid);
    return res.json({
      profile: acc ? sanitizeAccount(acc) : null,
      studentRecord: studentRow || null,
    });
  });

  app.get('/api/student/learning-access', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const acc = store.getAccountByUid(ctx.uid);
    const active = ctx.accountStatus === 'active' && ctx.admissionStatus !== 'Inactive' && ctx.admissionStatus !== 'Rejected';
    return res.json({
      authorized: active,
      uid: ctx.uid,
      role: ctx.role,
      branchId: ctx.branchId,
      curriculum: acc?.curriculum || 'cbse',
      admissionStatus: ctx.admissionStatus,
      unlockedModules: active
        ? [
            { id: 'videos', label: 'Video Lectures', route: 'videos' },
            { id: 'library', label: 'Study Notes', route: 'library' },
            { id: 'exam', label: 'Online Tests', route: 'exam' },
            { id: 'student', label: 'My Progress', route: ctx.role === 'international_student' ? 'international' : 'student' },
          ]
        : [],
    });
  });

  // =========================================================================
  // PUBLIC HOMEPAGE CMS DATA & INTERACTIVE SAMPLE TEST
  // =========================================================================

  app.get('/api/public/site-data', (_req, res) => {
    return res.json(store.getPublicSiteData());
  });

  app.post('/api/public/sample-test/submit', (req, res) => {
    if (!checkRateLimit(req, res, 'public_sample_test', 30, 15 * 60 * 1000)) return;
    try {
      const { studentName = 'Guest Scholar', classLevel = 'Class 10', answers } = req.body as {
        studentName?: string;
        classLevel?: string;
        answers?: Record<string, number>;
      };

      if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
        return res.status(400).json({ error: 'Answers map is required to grade the sample test.' });
      }

      const questions = store.getSampleTestQuestionsWithAnswers();
      if (questions.length === 0) {
        return res.status(503).json({ error: 'Sample test bank is temporarily empty.' });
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
      const attemptId = store.generateId('st_attempt');
      const now = store.nowIso();

      store.db
        .prepare(
          `INSERT INTO sample_test_attempts (
            attempt_id, student_name, class_level, score, max_score, percentage, answers_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          attemptId,
          String(studentName || 'Guest Scholar').trim().slice(0, 100) || 'Guest Scholar',
          String(classLevel || 'Class 10').trim().slice(0, 40),
          score,
          maxScore,
          percentage,
          JSON.stringify(answers),
          now
        );

      return res.status(201).json({
        attemptId,
        score,
        maxScore,
        percentage,
        submittedAt: now,
        results,
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to grade sample test.' });
    }
  });

  // =========================================================================
  // MODULE 5 & 6: PUBLIC ENQUIRIES -> ADMIN NOTIFICATIONS & ADMISSIONS
  // =========================================================================

  app.post('/api/enquiries', async (req, res) => {
    if (!checkRateLimit(req, res, 'public_enquiries', 10, 15 * 60 * 1000)) return;
    try {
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
      } = req.body as {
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
      };

      if (!studentName?.trim() || !phone?.trim() || phone.trim().length < 6) {
        return res.status(400).json({ error: 'Student name and valid contact number are required.' });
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

      const existing = store.db
        .prepare('SELECT * FROM public_enquiries WHERE idempotency_key = ?')
        .get(derivedKey) as { enquiry_id: string } | undefined;

      if (existing) {
        return res.status(200).json({
          enquiryId: existing.enquiry_id,
          deduplicated: true,
          admissionStatus: 'New Enquiry',
        });
      }

      const enquiryId = store.generateId('enq');
      const applicationId = store.generateId('app');
      const now = store.nowIso();

      store.db.exec('BEGIN');
      try {
        store.db
          .prepare(
            `INSERT INTO public_enquiries (
              enquiry_id, idempotency_key, student_name, phone_e164, phone_raw, country_code,
              email, program, board, message, branch_name, branch_id, study_mode, admission_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New Enquiry', ?)`
          )
          .run(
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
          );

        store.db
          .prepare(
            `INSERT INTO admission_applications (
              application_id, student_id, uid, full_name, phone_e164, country_code, email,
              class_id, subject, board, message, branch_id, academic_session, learning_mode, registration_method,
              phone_verified, email_verified, admission_status, notes, created_at, updated_at
            ) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-27', ?, 'public_enquiry', 0, 0, 'New Enquiry', ?, ?, ?)`
          )
          .run(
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
          );
        store.db.exec('COMMIT');
      } catch (txErr) {
        store.db.exec('ROLLBACK');
        throw txErr;
      }

      const emailAlertStatus = await sendAdminAlertEmail({
        subject: `[ERI] New Admission Enquiry: ${cleanName} (${cleanBranchName})`,
        text: `Enquiry from ${cleanName}\nPhone: ${e164Phone}\nProgram: ${cleanProgram}${cleanBoard ? `\nBoard: ${cleanBoard}` : ''}\nBranch: ${cleanBranchName}\nStudy Mode: ${studyMode}${cleanMessage ? `\nMessage: ${cleanMessage}` : ''}\nStatus: New Enquiry`,
      });

      const notif = store.createNotificationIdempotent({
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

      return res.status(201).json({
        enquiryId,
        applicationId,
        notificationId: notif.notification.notification_id,
        admissionStatus: 'New Enquiry',
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit enquiry.' });
    }
  });

  // ADMIN NOTIFICATION CENTER
  app.get('/api/admin/notifications', requireAdmin, (req: AuthedRequest, res) => {
    const scope = req.authCtx!.branchScope === 'none' ? 'all' : req.authCtx!.branchScope;
    const notifications = store.listNotifications(scope);
    const admissions = store.listAdmissions(scope);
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

    return res.json({
      notifications,
      counts: {
        unreadCount,
        newEnquiriesCount,
        newRegistrationsCount,
        pendingApprovalsCount,
      },
    });
  });

  app.patch('/api/admin/notifications/:id/read', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const readFlag = req.body?.read === false ? 0 : 1;
    const existing = store.db
      .prepare('SELECT * FROM notifications WHERE notification_id = ?')
      .get(id) as { branch_id: ServerBranchId } | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    const scope = req.authCtx!.branchScope;
    if (scope !== 'all' && scope !== 'none' && existing.branch_id !== scope) {
      return res.status(403).json({ error: 'Cross-branch notification access denied.' });
    }
    store.db
      .prepare('UPDATE notifications SET read = ?, updated_at = ? WHERE notification_id = ?')
      .run(readFlag, store.nowIso(), id);

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: readFlag ? 'NOTIFICATION_MARKED_READ' : 'NOTIFICATION_MARKED_UNREAD',
      targetPath: `notifications/${id}`,
      branchId: existing.branch_id,
    });
    return res.json({ updated: true, read: Boolean(readFlag) });
  });

  // ADMIN ADMISSION MANAGEMENT
  app.get('/api/admin/admissions', requireAdmin, (req: AuthedRequest, res) => {
    const scope = req.authCtx!.branchScope === 'none' ? 'all' : req.authCtx!.branchScope;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    return res.json({
      applications: store.listAdmissions(scope, statusFilter),
    });
  });

  const handleApproveAdmission = (req: AuthedRequest, res: Response) => {
    const { id } = req.params;
    const appRow = store.db
      .prepare('SELECT * FROM admission_applications WHERE application_id = ?')
      .get(id) as
      | {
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
        }
      | undefined;

    if (!appRow) {
      return res.status(404).json({ error: 'Admission application not found.' });
    }
    const scope = req.authCtx!.branchScope;
    if (scope !== 'all' && scope !== 'none' && appRow.branch_id !== scope) {
      return res.status(403).json({ error: 'Cross-branch admission modification denied.' });
    }

    const nextBranch = req.body?.branchId ? toSafeBranch(req.body.branchId) : appRow.branch_id;
    const nextClass = String(req.body?.classId || appRow.class_id || 'Class 12').slice(0, 40);
    const nextBatch = String(req.body?.batchId || appRow.batch_id || 'Bio-A').slice(0, 64);
    const nextSession = String(req.body?.academicSession || appRow.academic_session || '2026-27').slice(0, 32);
    const studentId = appRow.student_id || store.generateStudentId();
    const now = store.nowIso();

    store.db.exec('BEGIN');
    try {
      store.db
        .prepare(
          `UPDATE admission_applications
           SET student_id = ?, branch_id = ?, class_id = ?, batch_id = ?, academic_session = ?,
               admission_status = 'Admitted', updated_at = ?
           WHERE application_id = ?`
        )
        .run(studentId, nextBranch, nextClass, nextBatch, nextSession, now, id);

      if (appRow.uid) {
        store.db
          .prepare(
            `UPDATE auth_accounts
             SET student_id = ?, branch_id = ?, class_id = ?, batch_id = ?, academic_session = ?,
                 admission_status = 'Admitted', updated_at = ?
             WHERE uid = ?`
          )
          .run(studentId, nextBranch, nextClass, nextBatch, nextSession, now, appRow.uid);
      }

      const existingStu = store.db.prepare('SELECT student_id FROM students WHERE student_id = ?').get(studentId);
      if (existingStu) {
        store.db
          .prepare(
            `UPDATE students
             SET branch_id = ?, class_id = ?, batch_id = ?, academic_session = ?,
                 admission_status = 'Admitted', account_status = 'active', updated_at = ?
             WHERE student_id = ?`
          )
          .run(nextBranch, nextClass, nextBatch, nextSession, now, studentId);
      } else {
        store.db
          .prepare(
            `INSERT INTO students (
              student_id, uid, roll_no, full_name, phone_e164, country_code, email, guardian_name,
              class_id, subject, branch_id, batch_id, academic_session, curriculum,
              registration_method, phone_verified, email_verified, admission_status, account_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Admitted', 'active', ?, ?)`
          )
          .run(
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
          );
      }

      store.db
        .prepare(
          `UPDATE notifications
           SET admission_status = 'Admitted', student_id = ?, read = 1, updated_at = ?
           WHERE application_id = ?`
        )
        .run(studentId, now, id);
      store.db.exec('COMMIT');
    } catch (txErr) {
      store.db.exec('ROLLBACK');
      throw txErr;
    }

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'ADMISSION_APPROVED',
      targetPath: `admissionApplications/${id}`,
      branchId: nextBranch,
      details: `Approved student ${studentId} into ${nextBranch} (${nextClass} / ${nextBatch}).`,
    });

    return res.json({
      approved: true,
      applicationId: id,
      studentId,
      admissionStatus: 'Admitted',
      branchId: nextBranch,
      classId: nextClass,
      batchId: nextBatch,
      academicSession: nextSession,
    });
  };

  app.post('/api/admin/admissions/:id/approve', requireAdmin, handleApproveAdmission);

  app.post('/api/admin/admissions/:id/reject', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const reason = String(req.body?.reason || 'Rejected by administrator').slice(0, 300);
    const appRow = store.db
      .prepare('SELECT application_id, uid, student_id, branch_id FROM admission_applications WHERE application_id = ?')
      .get(id) as { application_id: string; uid: string | null; student_id: string | null; branch_id: ServerBranchId } | undefined;
    if (!appRow) {
      return res.status(404).json({ error: 'Admission application not found.' });
    }
    const scope = req.authCtx!.branchScope;
    if (scope !== 'all' && scope !== 'none' && appRow.branch_id !== scope) {
      return res.status(403).json({ error: 'Cross-branch admission access denied.' });
    }

    const now = store.nowIso();
    store.db
      .prepare(
        `UPDATE admission_applications SET admission_status = 'Rejected', notes = ?, updated_at = ? WHERE application_id = ?`
      )
      .run(reason, now, id);
    if (appRow.uid) {
      store.db
        .prepare(`UPDATE auth_accounts SET admission_status = 'Rejected', updated_at = ? WHERE uid = ?`)
        .run(now, appRow.uid);
    }
    if (appRow.student_id) {
      store.db
        .prepare(`UPDATE students SET admission_status = 'Rejected', updated_at = ? WHERE student_id = ?`)
        .run(now, appRow.student_id);
    }
    store.db
      .prepare(`UPDATE notifications SET admission_status = 'Rejected', read = 1, updated_at = ? WHERE application_id = ?`)
      .run(now, id);

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'ADMISSION_REJECTED',
      targetPath: `admissionApplications/${id}`,
      branchId: appRow.branch_id,
      details: reason,
    });

    return res.json({ rejected: true, admissionStatus: 'Rejected' });
  });

  app.post('/api/admin/admissions/:id/convert', requireAdmin, handleApproveAdmission);

  app.get('/api/admin/students', requireAdmin, (req: AuthedRequest, res) => {
    const scope = req.authCtx!.branchScope === 'none' ? 'all' : req.authCtx!.branchScope;
    return res.json({ students: store.listStudents(scope) });
  });

  app.patch('/api/admin/students/:id', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const stu = store.db.prepare('SELECT * FROM students WHERE student_id = ?').get(id) as
      | { student_id: string; uid: string | null; branch_id: ServerBranchId }
      | undefined;
    if (!stu) {
      return res.status(404).json({ error: 'Student record not found.' });
    }
    const scope = req.authCtx!.branchScope;
    if (scope !== 'all' && scope !== 'none' && stu.branch_id !== scope) {
      return res.status(403).json({ error: 'Cross-branch student modification denied.' });
    }

    const { branchId, classId, batchId, academicSession, admissionStatus, accountStatus } = req.body as {
      branchId?: string;
      classId?: string;
      batchId?: string;
      academicSession?: string;
      admissionStatus?: AdmissionStatusValue;
      accountStatus?: 'active' | 'suspended';
    };

    const nextBranch = branchId ? toSafeBranch(branchId) : stu.branch_id;
    const nextAccountStatus = accountStatus === 'suspended' ? 'suspended' : 'active';
    const nextAdmissionStatus: AdmissionStatusValue = admissionStatus || (nextAccountStatus === 'suspended' ? 'Inactive' : 'Admitted');
    const now = store.nowIso();

    store.db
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
      .run(
        nextBranch,
        classId ? classId.slice(0, 40) : null,
        batchId ? batchId.slice(0, 64) : null,
        academicSession ? academicSession.slice(0, 32) : null,
        nextAdmissionStatus,
        nextAccountStatus,
        now,
        id
      );

    if (stu.uid) {
      const bump = nextAccountStatus === 'suspended' || nextAdmissionStatus === 'Inactive' ? 1 : 0;
      store.db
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
        .run(
          nextBranch,
          classId ? classId.slice(0, 40) : null,
          batchId ? batchId.slice(0, 64) : null,
          academicSession ? academicSession.slice(0, 32) : null,
          nextAdmissionStatus,
          nextAccountStatus,
          bump,
          now,
          stu.uid
        );
    }

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: nextAccountStatus === 'suspended' ? 'STUDENT_DEACTIVATED' : 'STUDENT_PROFILE_UPDATED',
      targetPath: `students/${id}`,
      branchId: nextBranch,
      details: JSON.stringify({ branchId: nextBranch, classId, batchId, admissionStatus: nextAdmissionStatus, accountStatus: nextAccountStatus }),
    });

    return res.json({ updated: true, studentId: id, admissionStatus: nextAdmissionStatus, accountStatus: nextAccountStatus });
  });

  app.get('/api/admin/audit-logs', requireAdmin, (req: AuthedRequest, res) => {
    const scope = req.authCtx!.branchScope === 'none' ? 'all' : req.authCtx!.branchScope;
    return res.json({ logs: store.listAuditLogs(scope) });
  });

  // ADMIN-ASSISTED PASSWORD RESET APPROVAL & TEACHER ONBOARDING (ZERO PASSWORD VISIBILITY)
  app.get('/api/admin/password-resets', requireAdmin, (req: AuthedRequest, res) => {
    const scope = req.authCtx!.branchScope === 'none' ? 'all' : req.authCtx!.branchScope;
    return res.json({ requests: store.listPasswordResetRequests(scope) });
  });

  app.post('/api/admin/password-resets/:requestId/approve', requireAdmin, (req: AuthedRequest, res) => {
    const { requestId } = req.params;
    const resetReq = store.getPasswordResetRequest(requestId);
    if (!resetReq) {
      return res.status(404).json({ error: 'Password reset request not found.' });
    }
    const targetAcc = store.getAccountByUid(resetReq.target_uid);
    if (!targetAcc || targetAcc.role === 'admin') {
      return res.status(403).json({ error: 'Target account cannot be reset via admin recovery portal.' });
    }
    const scope = req.authCtx!.branchScope;
    if (scope !== 'all' && scope !== 'none' && targetAcc.branch_id !== scope) {
      return res.status(403).json({ error: 'Cross-branch password reset approval denied.' });
    }
    if (resetReq.status === 'completed' || resetReq.status === 'rejected') {
      return res.status(409).json({ error: `Request is already ${resetReq.status}.` });
    }

    const rawToken = generateResetToken();
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = Date.now() + 30 * 60 * 1000;
    store.approvePasswordResetRequest(requestId, req.authCtx!.uid, tokenHash, expiresAt);

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'PASSWORD_RESET_APPROVED',
      targetPath: `passwordResetRequests/${requestId}`,
      branchId: targetAcc.branch_id,
      details: `Issued single-use 30-min recovery link for ${targetAcc.uid}.`,
    });

    return res.json({
      approved: true,
      requestId,
      resetToken: rawToken,
      resetPath: `/#/login?resetToken=${encodeURIComponent(rawToken)}`,
      expiresAt,
    });
  });

  app.post('/api/admin/password-resets/:requestId/reject', requireAdmin, (req: AuthedRequest, res) => {
    const { requestId } = req.params;
    const reason = String(req.body?.reason || 'Identity verification unsuccessful').slice(0, 300);
    const resetReq = store.getPasswordResetRequest(requestId);
    if (!resetReq) {
      return res.status(404).json({ error: 'Password reset request not found.' });
    }
    const targetAcc = store.getAccountByUid(resetReq.target_uid);
    const scope = req.authCtx!.branchScope;
    if (targetAcc && scope !== 'all' && scope !== 'none' && targetAcc.branch_id !== scope) {
      return res.status(403).json({ error: 'Cross-branch password reset access denied.' });
    }
    store.rejectPasswordResetRequest(requestId, req.authCtx!.uid, reason);

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'PASSWORD_RESET_REJECTED',
      targetPath: `passwordResetRequests/${requestId}`,
      branchId: targetAcc?.branch_id || 'all',
      details: reason,
    });

    return res.json({ rejected: true, requestId });
  });

  app.get('/api/admin/teachers', requireAdmin, (req: AuthedRequest, res) => {
    const scope = req.authCtx!.branchScope === 'none' ? 'all' : req.authCtx!.branchScope;
    const rows = store.listTeachers(scope);
    return res.json({
      teachers: rows.map((row) => ({
        ...sanitizeAccount(row),
        hasPasswordSet: Boolean(row.password_hash),
        passwordUpdatedAt: row.password_updated_at || null,
      })),
    });
  });

  app.post('/api/admin/teachers', requireAdmin, (req: AuthedRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if ('password' in body || 'initialPassword' in body || 'temporaryPassword' in body) {
        return res.status(400).json({
          error:
            'Administrators cannot view, choose, or assign passwords for teachers. An encrypted one-time onboarding link will be issued so the teacher sets their own password.',
        });
      }

      const fullName = String(body.fullName || '').trim();
      const emailRaw = body.email ? String(body.email).trim().toLowerCase() : '';
      const phoneRaw = body.phoneNumber ? String(body.phoneNumber).trim() : '';
      const countryCode = String(body.countryCode || '+91');
      const subject = String(body.subject || 'Biology / Science').trim().slice(0, 100);
      const branchId = toSafeBranch(body.branchId ? String(body.branchId) : 'sobhan');
      const branchScopeRaw = body.branchScope ? String(body.branchScope) : branchId;
      const requestedScope: ServerBranchScope =
        branchScopeRaw === 'all' && req.authCtx!.branchScope === 'all' ? 'all' : branchId;

      if (!fullName) {
        return res.status(400).json({ error: 'Faculty full name is required.' });
      }
      if (!emailRaw && !phoneRaw) {
        return res.status(400).json({ error: 'Provide either a faculty email address or mobile number.' });
      }
      if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
        return res.status(400).json({ error: 'Enter a valid faculty email address.' });
      }

      let normalizedPhone: { e164: string; countryCode: string } | null = null;
      if (phoneRaw) {
        const norm = normalizePhoneNumber(countryCode, phoneRaw);
        normalizedPhone = { e164: norm.e164, countryCode: norm.countryCode };
      }

      if (emailRaw && store.getAccountByEmail(emailRaw)) {
        return res.status(409).json({ error: 'An account with this email address already exists.' });
      }
      if (normalizedPhone && store.getAccountByPhone(normalizedPhone.e164)) {
        return res.status(409).json({ error: 'An account with this mobile number already exists.' });
      }

      const allowedTeacherPerms = new Set(getDefaultPermissionsForRole('teacher'));
      const rawPerms = Array.isArray(body.permissions)
        ? body.permissions.map((p) => String(p).trim()).filter((p) => allowedTeacherPerms.has(p))
        : [];
      const finalPerms = rawPerms.length > 0 ? rawPerms : getDefaultPermissionsForRole('teacher');

      const uid = store.generateId('tch_u');
      const now = store.nowIso();
      const onboardingToken = generateResetToken();
      const tokenHash = sha256Hex(onboardingToken);
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

      store.db.exec('BEGIN');
      try {
        store.db
          .prepare(
            `INSERT INTO auth_accounts (
              uid, student_id, full_name, phone_e164, country_code, email, password_hash,
              role, permissions_json, branch_id, branch_scope, curriculum, subject,
              registration_method, phone_verified, email_verified, admission_status, account_status, token_version, created_at, updated_at
            ) VALUES (?, NULL, ?, ?, ?, ?, NULL, 'teacher', ?, ?, ?, 'cbse', ?, 'admin_invited_teacher', ?, ?, 'Admitted', 'active', 1, ?, ?)`
          )
          .run(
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
          );

        store.createPasswordResetRequest({
          targetUid: uid,
          requestedRole: 'teacher',
          identifierSubmitted: emailRaw || normalizedPhone!.e164,
          verificationNote: 'Admin teacher account onboarding',
          status: 'token_issued',
          tokenHash,
          tokenExpiresAt: expiresAt,
          approvedByUid: req.authCtx!.uid,
        });
        store.db.exec('COMMIT');
      } catch (txErr) {
        store.db.exec('ROLLBACK');
        throw txErr;
      }

      store.writeAuditLog({
        actorUid: req.authCtx!.uid,
        actorRole: req.authCtx!.role,
        action: 'TEACHER_ACCOUNT_CREATED',
        targetPath: `teachers/${uid}`,
        branchId,
        details: `Created teacher ${fullName.slice(0, 80)} with passwordless onboarding link.`,
      });

      const createdAcc = store.getAccountByUid(uid)!;
      return res.status(201).json({
        created: true,
        teacher: {
          ...sanitizeAccount(createdAcc),
          hasPasswordSet: false,
          passwordUpdatedAt: null,
        },
        onboardingToken,
        onboardingPath: `/#/login?resetToken=${encodeURIComponent(onboardingToken)}`,
        expiresAt,
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create teacher account.' });
    }
  });

  app.patch('/api/admin/teachers/:uid', requireAdmin, (req: AuthedRequest, res) => {
    const { uid } = req.params;
    const existing = store.getAccountByUid(uid);
    if (!existing || existing.role !== 'teacher') {
      return res.status(404).json({ error: 'Teacher account not found.' });
    }
    const adminScope = req.authCtx!.branchScope;
    if (adminScope !== 'all' && adminScope !== 'none' && existing.branch_id !== adminScope) {
      return res.status(403).json({ error: 'Cross-branch teacher modification denied.' });
    }

    const { branchId, branchScope, subject, permissions, accountStatus } = req.body as {
      branchId?: string;
      branchScope?: ServerBranchScope;
      subject?: string;
      permissions?: string[];
      accountStatus?: 'active' | 'suspended';
    };

    const nextBranch = branchId ? toSafeBranch(branchId) : existing.branch_id;
    const nextScope: ServerBranchScope =
      branchScope === 'all' && adminScope === 'all' ? 'all' : branchScope ? toSafeBranch(branchScope) : existing.branch_scope;
    const nextStatus = accountStatus === 'suspended' ? 'suspended' : 'active';
    const allowedPerms = new Set(getDefaultPermissionsForRole('teacher'));
    const nextPermsJson = Array.isArray(permissions)
      ? JSON.stringify(permissions.map((p) => String(p).trim()).filter((p) => allowedPerms.has(p)))
      : existing.permissions_json || JSON.stringify(getDefaultPermissionsForRole('teacher'));
    const bump = nextStatus === 'suspended' ? 1 : 0;
    const now = store.nowIso();

    store.db
      .prepare(
        `UPDATE auth_accounts
         SET branch_id = ?, branch_scope = ?, subject = COALESCE(?, subject), permissions_json = ?,
             account_status = ?, token_version = token_version + ?, updated_at = ?
         WHERE uid = ?`
      )
      .run(nextBranch, nextScope, subject ? subject.slice(0, 100) : null, nextPermsJson, nextStatus, bump, now, uid);

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: nextStatus === 'suspended' ? 'TEACHER_SUSPENDED' : 'TEACHER_UPDATED',
      targetPath: `teachers/${uid}`,
      branchId: nextBranch,
      details: `Updated teacher permissions/status (${nextStatus}).`,
    });

    const updated = store.getAccountByUid(uid)!;
    return res.json({
      updated: true,
      teacher: {
        ...sanitizeAccount(updated),
        hasPasswordSet: Boolean(updated.password_hash),
        passwordUpdatedAt: updated.password_updated_at || null,
      },
    });
  });

  // TEACHER PORTAL — STRICTLY BRANCH-SCOPED ROSTER (NO SECRETS OR PASSWORD HASHES)
  app.get('/api/teacher/students', requireStaffOrAdmin, (req: AuthedRequest, res) => {
    if (!hasPermission(req.authCtx, 'view_assigned_students')) {
      return res.status(403).json({ error: 'Your account lacks view_assigned_students permission.' });
    }
    const scope: ServerBranchScope =
      req.authCtx!.role === 'admin' || req.authCtx!.branchScope === 'all' ? 'all' : req.authCtx!.branchId;
    const rows = store.listStudents(scope);
    return res.json({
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
  });

  // =========================================================================
  // ADMIN PUBLIC SITE & CONTENT CMS ROUTES
  // =========================================================================

  app.put('/api/admin/site-config/branches', requireAdmin, (req: AuthedRequest, res) => {
    try {
      const { branches } = req.body as {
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
      };
      if (!Array.isArray(branches) || branches.length === 0) {
        return res.status(400).json({ error: 'At least one branch configuration is required.' });
      }

      for (const b of branches) {
        const mapsUrl = String(b.mapsUrl || '').trim();
        if (mapsUrl && !isSafePublicUrlOrAssetPath(mapsUrl)) {
          return res.status(400).json({ error: 'Branch Google Maps link must be a valid http/https URL.' });
        }
      }

      const now = store.nowIso();
      const upsert = store.db.prepare(
        `INSERT INTO site_branches (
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
          updated_at = excluded.updated_at`
      );

      store.db.exec('BEGIN');
      try {
        branches.forEach((b, idx) => {
          const id =
            String(b.id || `branch_${idx + 1}`)
              .replace(/[^a-zA-Z0-9_-]/g, '')
              .slice(0, 40) || `branch_${idx + 1}`;
          const mapsUrl = String(b.mapsUrl || '').trim();
          upsert.run(
            id,
            String(b.name || 'ERI Branch').trim().slice(0, 120),
            String(b.shortName || b.name || 'ERI Branch').trim().slice(0, 120),
            String(b.address || '').trim().slice(0, 260),
            String(b.timings || '').trim().slice(0, 140),
            mapsUrl,
            String(b.phone || '').trim().slice(0, 40),
            String(b.badge || '').trim().slice(0, 80),
            String(b.accessibilityNote || '').trim().slice(0, 200),
            String(b.ratingLabel || '').trim().slice(0, 80),
            idx + 1,
            now
          );
        });
        store.db.exec('COMMIT');
      } catch (txErr) {
        store.db.exec('ROLLBACK');
        throw txErr;
      }

      store.writeAuditLog({
        actorUid: req.authCtx!.uid,
        actorRole: req.authCtx!.role,
        action: 'SITE_BRANCHES_UPDATED',
        targetPath: 'siteConfig/branches',
        branchId: 'all',
        details: `Updated ${branches.length} branch records`,
      });

      return res.json({ updated: true, branches: store.getPublicSiteData().branches });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update branches.' });
    }
  });

  app.put('/api/admin/site-config/contact', requireAdmin, (req: AuthedRequest, res) => {
    const {
      phonePrimary = '+91 7319785754',
      whatsappNumber = '917319785754',
      email = 'educationrevolution90@gmail.com',
      instagramUrl = '',
      youtubeUrl = '',
      facebookUrl = '',
      telegramUrl = '',
    } = req.body as Record<string, string>;

    for (const urlVal of [instagramUrl, youtubeUrl, facebookUrl, telegramUrl]) {
      if (urlVal && !isSafePublicUrlOrAssetPath(urlVal)) {
        return res.status(400).json({ error: 'Social URLs must use valid http:// or https:// links.' });
      }
    }

    const now = store.nowIso();
    store.db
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
      .run(
        String(phonePrimary).trim().slice(0, 40),
        String(whatsappNumber).replace(/[^\d]/g, '').slice(0, 20),
        String(email).trim().slice(0, 140),
        String(instagramUrl || '').trim().slice(0, 260),
        String(youtubeUrl || '').trim().slice(0, 260),
        String(facebookUrl || '').trim().slice(0, 260),
        String(telegramUrl || '').trim().slice(0, 260),
        now
      );

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'SITE_CONTACT_UPDATED',
      targetPath: 'siteConfig/contact',
      branchId: 'all',
    });

    return res.json({ updated: true, contact: store.getPublicSiteData().contact });
  });

  app.post('/api/admin/content/posters', requireAdmin, (req: AuthedRequest, res) => {
    try {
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
      } = req.body as {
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
      };

      if (!title?.trim()) {
        return res.status(400).json({ error: 'Poster title is required.' });
      }
      let resolvedImg = String(imageUrl || '').trim();
      if (imageBase64) {
        resolvedImg = saveUploadedPosterImage(imageBase64);
      } else if (resolvedImg && !isSafePublicUrlOrAssetPath(resolvedImg)) {
        return res.status(400).json({ error: 'Poster image URL must be an https URL or local /assets path.' });
      }

      const posterId = id?.trim() || store.generateId('poster');
      const now = store.nowIso();
      store.db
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
        .run(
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
          now
        );

      store.writeAuditLog({
        actorUid: req.authCtx!.uid,
        actorRole: req.authCtx!.role,
        action: 'POSTER_SAVED',
        targetPath: `sitePosters/${posterId}`,
        branchId: 'all',
        details: title.trim().slice(0, 80),
      });

      return res.status(201).json({ saved: true, id: posterId, posters: store.getPublicSiteData().posters });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save poster.' });
    }
  });

  app.delete('/api/admin/content/posters/:id', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const info = store.db.prepare('DELETE FROM site_posters WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Poster not found.' });
    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'POSTER_DELETED',
      targetPath: `sitePosters/${id}`,
      branchId: 'all',
    });
    return res.json({ deleted: true, posters: store.getPublicSiteData().posters });
  });

  app.post('/api/admin/content/courses', requireAdmin, (req: AuthedRequest, res) => {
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
    } = req.body as {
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
    };

    if (!title?.trim()) return res.status(400).json({ error: 'Course title is required.' });
    if (imageUrl && !isSafePublicUrlOrAssetPath(imageUrl)) {
      return res.status(400).json({ error: 'Invalid course image path.' });
    }
    const courseId = id?.trim() || store.generateId('course');
    const cleanHighlights = Array.isArray(highlights) ? highlights.map((h) => String(h).trim()).filter(Boolean) : [];

    store.db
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
      .run(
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
        store.nowIso()
      );

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'COURSE_SAVED',
      targetPath: `siteCourses/${courseId}`,
      branchId: 'all',
      details: title.trim().slice(0, 80),
    });

    return res.status(201).json({ saved: true, id: courseId, courses: store.getPublicSiteData().courses });
  });

  app.delete('/api/admin/content/courses/:id', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const info = store.db.prepare('DELETE FROM site_courses WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Course not found.' });
    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'COURSE_DELETED',
      targetPath: `siteCourses/${id}`,
      branchId: 'all',
    });
    return res.json({ deleted: true, courses: store.getPublicSiteData().courses });
  });

  app.post('/api/admin/content/teachers', requireAdmin, (req: AuthedRequest, res) => {
    try {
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
      } = req.body as Record<string, string | number | undefined>;

      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Teacher name is required.' });
      }
      let resolvedPhoto = String(photoUrl || '').trim();
      if (photoBase64 && typeof photoBase64 === 'string') {
        resolvedPhoto = saveUploadedPosterImage(photoBase64);
      } else if (resolvedPhoto && !isSafePublicUrlOrAssetPath(resolvedPhoto)) {
        return res.status(400).json({ error: 'Invalid teacher photo URL.' });
      }

      const teacherId = (id ? String(id).trim() : '') || store.generateId('teacher');
      store.db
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
        .run(
          teacherId,
          String(name).trim().slice(0, 100),
          String(role).trim().slice(0, 120),
          String(subjects).trim().slice(0, 160),
          String(experience).trim().slice(0, 100),
          String(bio).trim().slice(0, 500),
          resolvedPhoto,
          String(introNotes).trim().slice(0, 400),
          Number(sortOrder) || 10,
          store.nowIso()
        );

      store.writeAuditLog({
        actorUid: req.authCtx!.uid,
        actorRole: req.authCtx!.role,
        action: 'TEACHER_SAVED',
        targetPath: `siteTeachers/${teacherId}`,
        branchId: 'all',
        details: String(name).trim(),
      });

      return res.status(201).json({ saved: true, id: teacherId, teachers: store.getPublicSiteData().teachers });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save teacher.' });
    }
  });

  app.delete('/api/admin/content/teachers/:id', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const info = store.db.prepare('DELETE FROM site_teachers WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Teacher not found.' });
    return res.json({ deleted: true, teachers: store.getPublicSiteData().teachers });
  });

  app.post('/api/admin/content/videos', requireAdmin, (req: AuthedRequest, res) => {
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
    } = req.body as {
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
    };

    if (!title?.trim()) return res.status(400).json({ error: 'Video title is required.' });
    if (thumbnailUrl && !isSafePublicUrlOrAssetPath(thumbnailUrl)) {
      return res.status(400).json({ error: 'Invalid thumbnail URL.' });
    }
    const videoId = id?.trim() || store.generateId('vid');
    const cleanTopics = Array.isArray(keyTopics) ? keyTopics.map((t) => String(t).trim()).filter(Boolean) : [];

    store.db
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
      .run(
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
        store.nowIso()
      );

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'VIDEO_SAVED',
      targetPath: `siteVideos/${videoId}`,
      branchId: 'all',
      details: title.trim(),
    });

    return res.status(201).json({ saved: true, id: videoId, videos: store.getPublicSiteData().videos });
  });

  app.delete('/api/admin/content/videos/:id', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const info = store.db.prepare('DELETE FROM site_videos WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Video not found.' });
    return res.json({ deleted: true, videos: store.getPublicSiteData().videos });
  });

  app.post('/api/admin/content/announcements', requireAdmin, (req: AuthedRequest, res) => {
    const { id, title, category = 'Institute Notice', dateLabel = '2026–27 Session', body, ctaLabel = 'Enquire Now' } =
      req.body as Record<string, string | undefined>;
    if (!title?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Announcement title and body are required.' });
    }
    const annId = id?.trim() || store.generateId('ann_site');
    store.db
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
      .run(
        annId,
        title.trim().slice(0, 140),
        String(category).trim().slice(0, 60),
        String(dateLabel).trim().slice(0, 60),
        body.trim().slice(0, 500),
        String(ctaLabel).trim().slice(0, 40),
        store.nowIso()
      );

    store.writeAuditLog({
      actorUid: req.authCtx!.uid,
      actorRole: req.authCtx!.role,
      action: 'SITE_ANNOUNCEMENT_SAVED',
      targetPath: `siteAnnouncements/${annId}`,
      branchId: 'all',
      details: title.trim(),
    });

    return res.status(201).json({ saved: true, id: annId, announcements: store.getPublicSiteData().announcements });
  });

  app.delete('/api/admin/content/announcements/:id', requireAdmin, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const info = store.db.prepare('DELETE FROM site_announcements WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Announcement not found.' });
    return res.json({ deleted: true, announcements: store.getPublicSiteData().announcements });
  });

  // =========================================================================
  // EXISTING AI, WHATSAPP & DISABLED-IN-PHASE-2 RAZORPAY ROUTES
  // =========================================================================

  app.post('/api/ai/generate-questions', requireStaffOrAdmin, async (req: AuthedRequest, res) => {
    if (!hasPermission(req.authCtx, 'generate_questions')) {
      return res.status(403).json({ error: 'Missing permission: generate_questions.' });
    }
    if (!ai) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in server secrets.',
      });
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
    } = req.body as {
      subject?: string;
      classLevel?: string;
      topic?: string;
      curriculum?: string;
      count?: number;
      fileBase64?: string;
      fileMimeType?: string;
      sourceNotes?: string;
    };

    const clampedCount = Math.min(Math.max(Number(count) || 5, 1), 12);

    try {
      const instructionPrompt = `You are a senior academic assessment author for Education Revolution Institute (${curriculum}, ${classLevel}, Subject: ${subject}).
Generate exactly ${clampedCount} high-quality exam questions focused on topic "${topic}".
Include a balanced mix of MCQs (4 distinct options and zero-indexed correctIdx 0..3) and 1-2 short subjective board-style questions (type: "subj" with a grading rubric).
Keep every prompt unambiguous, academically accurate, and suitable for teacher review before publishing.
${sourceNotes ? `Base questions on these syllabus notes:\n${sourceNotes.slice(0, 8000)}` : ''}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (fileBase64 && fileMimeType) {
        parts.push({
          inlineData: {
            mimeType: fileMimeType,
            data: fileBase64,
          },
        });
      }
      parts.push({ text: instructionPrompt });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING, description: 'mcq or subj' },
                topic: { type: Type.STRING },
                prompt: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIdx: { type: Type.INTEGER },
                rubric: { type: Type.STRING },
              },
              required: ['type', 'topic', 'prompt'],
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '[]').trim());
      return res.json({ questions: Array.isArray(parsed) ? parsed : [] });
    } catch (err) {
      return res.status(502).json({
        error: 'Gemini question generation failed.',
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/ai/adaptive-recommendations', requireAuth, async (req: AuthedRequest, res) => {
    const {
      studentName = 'Scholar',
      curriculum = 'CBSE',
      weakTopics = [],
      videoProgressSummary = [],
    } = req.body as {
      studentName?: string;
      curriculum?: string;
      weakTopics?: string[];
      videoProgressSummary?: Array<{ title: string; progressPct: number }>;
    };

    if (!ai) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in server secrets.',
      });
    }

    try {
      const prompt = `Analyze student ${studentName} (${curriculum}) learning signals:
Weak exam topics: ${weakTopics.length ? weakTopics.join(', ') : 'None flagged yet'}
Recent lecture completion: ${
        videoProgressSummary.length
          ? videoProgressSummary.map((v) => `${v.title}: ${v.progressPct}%`).join('; ')
          : 'No video logs yet'
      }
Provide 3 concrete, explainable study recommendations linking weak topics to revision actions, practice checkpoints, and science lab simulations.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                reason: { type: Type.STRING },
                nextAction: { type: Type.STRING },
                priority: { type: Type.STRING, description: 'High, Medium, or Review' },
              },
              required: ['topic', 'reason', 'nextAction', 'priority'],
            },
          },
        },
      });

      const recommendations = JSON.parse((response.text ?? '[]').trim());
      return res.json({ recommendations });
    } catch (err) {
      return res.status(502).json({
        error: 'Adaptive recommendation service failed.',
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // LiveKit WebRTC room access token minting (Teachers/Admin publish, Students subscribe)
  app.post('/api/livekit/token', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (
      ctx.accountStatus !== 'active' ||
      ctx.admissionStatus === 'Inactive' ||
      ctx.admissionStatus === 'Rejected'
    ) {
      return res.status(403).json({ error: 'Active enrollment required to join LiveKit virtual classrooms.' });
    }
    const rawRoom = String((req.body as { roomName?: string })?.roomName || 'eri-live-classroom')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    const roomName = rawRoom || 'eri-live-classroom';
    const isHost = ctx.role === 'admin' || ctx.role === 'teacher';

    try {
      const result = mintLiveKitToken({
        roomName,
        identity: ctx.uid,
        displayName: ctx.displayName,
        canPublish: isHost,
        roomAdmin: isHost,
      });
      store.writeAuditLog({
        actorUid: ctx.uid,
        actorRole: ctx.role,
        action: 'LIVEKIT_TOKEN_ISSUED',
        targetPath: `liveRooms/${roomName}`,
        branchId: ctx.branchId,
        details: `canPublish=${isHost}`,
      });
      return res.json(result);
    } catch (err) {
      return res.status(503).json({
        error: err instanceof Error ? err.message : 'LiveKit configuration unavailable.',
      });
    }
  });

  // Optional Razorpay payments (Disabled by default unless RAZORPAY_ENABLED === 'true')
  app.post('/api/payments/razorpay/create-order', requireAuth, async (req: AuthedRequest, res) => {
    if (process.env.RAZORPAY_ENABLED !== 'true') {
      return res.status(503).json({
        error:
          'Online Razorpay payments are currently disabled (RAZORPAY_ENABLED != "true"). Record offline/counter fees in Fee Management.',
      });
    }
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      return res.status(503).json({ error: 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are not configured.' });
    }

    const { amountInr, currency = 'INR', receipt, notes } = req.body as {
      amountInr?: number;
      currency?: string;
      receipt?: string;
      notes?: Record<string, string>;
    };
    const amount = Number(amountInr);
    if (!Number.isFinite(amount) || amount < 1 || amount > 500000) {
      return res.status(400).json({ error: 'Payment amountInr must be between ₹1 and ₹5,00,000.' });
    }
    const amountPaise = Math.round(amount * 100);
    const safeCurrency = currency === 'USD' || currency === 'AED' || currency === 'GBP' ? currency : 'INR';
    const safeReceipt = String(receipt || `eri_rcpt_${Date.now()}`).slice(0, 40);

    try {
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: safeCurrency,
          receipt: safeReceipt,
          notes: { ...(notes || {}), uid: req.authCtx!.uid },
        }),
      });
      const orderJson = (await rzpRes.json().catch(() => ({}))) as {
        id?: string;
        amount?: number;
        currency?: string;
        error?: { description?: string };
      };
      if (!rzpRes.ok || !orderJson.id) {
        return res.status(rzpRes.status >= 400 ? rzpRes.status : 502).json({
          error: orderJson.error?.description || `Razorpay order creation failed (HTTP ${rzpRes.status}).`,
        });
      }

      const now = store.nowIso();
      store.db
        .prepare(
          `INSERT INTO payment_orders (
            order_id, uid, student_id, amount_paise, currency, receipt, status, notes_json, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, 'created', ?, ?, ?)`
        )
        .run(orderJson.id, req.authCtx!.uid, amountPaise, safeCurrency, safeReceipt, JSON.stringify(notes || {}), now, now);

      return res.json({
        order: { id: orderJson.id, amount: orderJson.amount ?? amountPaise, currency: orderJson.currency ?? safeCurrency },
        keyId,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed connecting to Razorpay Orders API.',
      });
    }
  });

  app.post('/api/payments/razorpay/verify-signature', requireAuth, (req: AuthedRequest, res) => {
    if (process.env.RAZORPAY_ENABLED !== 'true') {
      return res.status(503).json({
        error: 'Online Razorpay signature verification is currently disabled.',
      });
    }
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keySecret) {
      return res.status(503).json({ error: 'RAZORPAY_KEY_SECRET is not configured.' });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Missing Razorpay payment verification fields.' });
    }

    const orderRow = store.db
      .prepare('SELECT order_id, uid FROM payment_orders WHERE order_id = ?')
      .get(razorpay_order_id) as { order_id: string; uid: string } | undefined;
    if (orderRow && orderRow.uid !== req.authCtx!.uid && req.authCtx!.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized to verify another user payment order.' });
    }

    if (!verifyRazorpayHmac(`${razorpay_order_id}|${razorpay_payment_id}`, razorpay_signature, keySecret)) {
      return res.status(401).json({ verified: false, error: 'Invalid Razorpay payment signature.' });
    }

    if (orderRow) {
      store.db
        .prepare(
          `UPDATE payment_orders
           SET status = 'verified', payment_id = ?, signature_verified = 1, updated_at = ?
           WHERE order_id = ?`
        )
        .run(razorpay_payment_id, store.nowIso(), razorpay_order_id);
    }

    return res.json({ verified: true, orderId: razorpay_order_id, paymentId: razorpay_payment_id });
  });

  app.post('/api/payments/razorpay/webhook', (req, res) => {
    if (process.env.RAZORPAY_ENABLED !== 'true') {
      return res.status(503).json({ error: 'Online Razorpay webhooks are currently disabled.' });
    }
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' });
    }
    const signature = String(req.headers['x-razorpay-signature'] || '');
    const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
    if (!verifyRazorpayHmac(rawPayload, signature, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
    }
    const event = JSON.parse(rawPayload || '{}') as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
    };
    const orderId = event.payload?.payment?.entity?.order_id;
    const paymentId = event.payload?.payment?.entity?.id;
    if (orderId) {
      const nextStatus =
        event.event === 'payment.captured' || event.event === 'order.paid'
          ? 'paid'
          : event.event === 'payment.failed'
          ? 'failed'
          : 'webhook_received';
      store.db
        .prepare(
          `UPDATE payment_orders
           SET status = ?, payment_id = COALESCE(?, payment_id), webhook_event = ?, updated_at = ?
           WHERE order_id = ?`
        )
        .run(nextStatus, paymentId ?? null, event.event || 'unknown', store.nowIso(), orderId);
    }
    return res.json({ received: true, event: event.event || 'unknown' });
  });

  app.post('/api/whatsapp/dispatch', requireStaffOrAdmin, async (req: AuthedRequest, res) => {
    if (!checkRateLimit(req, res, 'whatsapp_dispatch', 30, 60 * 1000)) return;
    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!token || !phoneNumberId) {
      return res.status(503).json({
        error:
          'WhatsApp Business Cloud API credentials (WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID) are not configured. No message was delivered.',
      });
    }

    const { toPhone, message } = req.body as { toPhone?: string; message?: string };
    const cleanDigits = String(toPhone || '').replace(/[^\d]/g, '');
    if (cleanDigits.length < 10 || cleanDigits.length > 15 || !message?.trim()) {
      return res.status(400).json({ error: 'Valid recipient phone digits (10–15 digits) and message are required.' });
    }

    try {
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
        store.writeAuditLog({
          actorUid: req.authCtx!.uid,
          actorRole: req.authCtx!.role,
          action: 'WHATSAPP_DISPATCH_FAILED',
          targetPath: 'whatsapp/messages',
          branchId: req.authCtx!.branchId,
          details: waJson.error?.message || `HTTP ${waRes.status}`,
        });
        return res.status(waRes.status >= 400 ? waRes.status : 502).json({
          dispatched: false,
          error: waJson.error?.message || `WhatsApp Cloud API rejected message (HTTP ${waRes.status}).`,
        });
      }
      store.writeAuditLog({
        actorUid: req.authCtx!.uid,
        actorRole: req.authCtx!.role,
        action: 'WHATSAPP_DISPATCH_CONFIRMED',
        targetPath: 'whatsapp/messages',
        branchId: req.authCtx!.branchId,
        details: `messageId=${messageId}`,
      });
      return res.json({ dispatched: true, messageId });
    } catch (err) {
      return res.status(502).json({
        dispatched: false,
        error: 'Failed calling WhatsApp Business Cloud API.',
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return app;
}

async function startServer() {
  const app = createServerApp();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ERI Full-Stack Server listening on http://0.0.0.0:${port}`);
  });
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed starting server:', err);
    process.exit(1);
  });
}
