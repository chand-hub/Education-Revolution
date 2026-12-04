import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { onRequest } from '../functions/api/[[route]]';
import { hashPasswordArgon2id, hashPasswordPbkdf2, verifySessionToken } from '../functions/_lib/security';
import { CloudflareEnv, D1Database, D1PreparedStatement, PagesEventContext } from '../functions/_lib/types';
import { verifyPassword as verifyExpressPassword } from '../server/security';

class SqliteD1Prepared implements D1PreparedStatement {
  private values: SQLInputValue[] = [];
  constructor(private db: DatabaseSync, private sql: string) {}

  bind(...values: unknown[]): D1PreparedStatement {
    this.values = values.map((v) => (v === undefined ? null : (v as SQLInputValue)));
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.values) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async run<T = Record<string, unknown>>() {
    const info = this.db.prepare(this.sql).run(...this.values);
    return {
      success: true,
      meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) },
      results: [] as T[],
    };
  }

  async all<T = Record<string, unknown>>() {
    const rows = this.db.prepare(this.sql).all(...this.values) as T[];
    return { results: rows, success: true, meta: {} };
  }
}

function createInMemoryD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  return {
    prepare(query: string) {
      return new SqliteD1Prepared(sqlite, query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      sqlite.exec('BEGIN');
      try {
        const out: Array<{ results?: T[]; success: boolean }> = [];
        for (const stmt of statements) {
          const res = await stmt.run<T>();
          out.push({ success: res.success, results: res.results });
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(query: string) {
      const t0 = Date.now();
      sqlite.exec(query);
      return { count: 1, duration: Date.now() - t0 };
    },
  };
}

async function callCf(
  env: CloudflareEnv,
  method: string,
  routePath: string,
  options?: { body?: unknown; headers?: Record<string, string>; rawBody?: string }
): Promise<Response> {
  const headers = new Headers(options?.headers || {});
  let body: string | undefined;
  if (options?.rawBody !== undefined) {
    body = options.rawBody;
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  } else if (options?.body !== undefined) {
    body = JSON.stringify(options.body);
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  }

  const req = new Request(`https://eri-darbhanga.pages.dev${routePath}`, {
    method,
    headers,
    body,
  });

  const ctx: PagesEventContext<CloudflareEnv> = {
    request: req,
    env,
    params: { route: routePath.replace(/^\/api\/?/, '').split('/').filter(Boolean) },
  };
  return onRequest(ctx);
}

describe('Cloudflare Pages Functions Backend Audit & Parity', () => {
  it('contains zero Node-only imports or process.env access inside /functions/', () => {
    const fnDir = path.resolve(process.cwd(), 'functions');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts')) files.push(full);
      }
    };
    walk(fnDir);
    assert.ok(files.length >= 4);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(!/from\s+['"]node:/.test(content), `Found forbidden node:* import in ${file}`);
      assert.ok(!/\bprocess\.env\b/.test(content), `Found forbidden process.env reference in ${file}`);
    }
  });

  it('fails closed when SESSION_SECRET is missing or too short and keeps PBKDF2 cross-compatible with Express', async () => {
    const db = createInMemoryD1();
    const envNoSecret: CloudflareEnv = { DB: db };

    const healthRes = await callCf(envNoSecret, 'GET', '/api/health');
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      runtime: string;
      databaseConnected: boolean;
      sessionSecretConfigured: boolean;
    };
    assert.equal(healthJson.runtime, 'cloudflare-pages-functions');
    assert.equal(healthJson.databaseConnected, true);
    assert.equal(healthJson.sessionSecretConfigured, false);

    // Token verification must fail closed without valid secret
    assert.equal(await verifySessionToken(envNoSecret, 'a.b.c'), null);
    assert.equal(await verifySessionToken({ DB: db, SESSION_SECRET: 'too_short' }, 'a.b.c'), null);

    // Admin setup must not issue a session when SESSION_SECRET is absent
    const setupFail = await callCf(envNoSecret, 'POST', '/api/auth/admin/setup', {
      body: {
        phoneNumber: '7319785754',
        countryCode: '+91',
        fullName: 'Super Admin',
        password: 'AdminPass@2026',
        confirmPassword: 'AdminPass@2026',
      },
    });
    assert.ok(setupFail.status >= 400);

    // Cross-runtime PBKDF2 compatibility: hash minted on Edge Web Crypto verifies in Express Node crypto
    const edgeHash = await hashPasswordPbkdf2('CrossRuntimePass@2026');
    assert.ok(edgeHash.startsWith('$pbkdf2-sha256$100000$'));
    assert.equal(await verifyExpressPassword('CrossRuntimePass@2026', edgeHash), true);
    assert.equal(await verifyExpressPassword('WrongPass@2026', edgeHash), false);
  });

  it('runs D1 hardening migrations and supports Argon2id, PBKDF2 upgrade, CSRF, 410 OTP, teacher onboarding, admin recovery, Resend, WhatsApp, LiveKit, health probe, and D1 rate limiting', async () => {
    const db = createInMemoryD1();
    const migrationSql = fs.readFileSync(path.resolve(process.cwd(), 'migrations/0001_eri_schema.sql'), 'utf8');
    const hardeningSql = fs.readFileSync(path.resolve(process.cwd(), 'migrations/0002_auth_hardening.sql'), 'utf8');
    await db.exec(migrationSql);
    await db.exec(hardeningSql);

    // Ensure Argon2id on Edge Web Worker verifies cleanly in Express Node runtime too
    const edgeArgon = await hashPasswordArgon2id('ArgonEdgeParity@2026');
    assert.ok(edgeArgon.startsWith('$argon2id$'));
    assert.equal(await verifyExpressPassword('ArgonEdgeParity@2026', edgeArgon), true);

    const env: CloudflareEnv = {
      DB: db,
      SESSION_SECRET: 'cloudflare_edge_test_session_secret_2026',
      FIREBASE_PROJECT_ID: 'industrious-dimension-50z9n',
      RESEND_API_KEY: 're_cf_secret_key',
      NOTIFY_FROM_EMAIL: 'noreply@eri.edu.in',
      ADMIN_ALERT_EMAIL: 'educationrevolution90@gmail.com',
      WHATSAPP_ACCESS_TOKEN: 'EAAG_cf_secret_wa_token',
      WHATSAPP_PHONE_NUMBER_ID: '9988776655',
      LIVEKIT_URL: 'wss://eri-edge.livekit.cloud',
      LIVEKIT_API_KEY: 'LKCFKey',
      LIVEKIT_API_SECRET: 'LKCFSecret_SuperLong_2026',
      GEMINI_API_KEY: 'AIza_cf_secret_gemini',
      TWILIO_ACCOUNT_SID: 'AC_CF_SID',
      TWILIO_AUTH_TOKEN: 'CF_TWILIO_SECRET',
      TWILIO_FROM_NUMBER: '+15005550006',
      MSG91_AUTH_KEY: 'CF_MSG91_SECRET',
      MSG91_TEMPLATE_ID: 'tmpl_cf',
      RAZORPAY_KEY_ID: 'rzp_cf_key',
      RAZORPAY_KEY_SECRET: 'CF_RZP_SECRET',
      RAZORPAY_WEBHOOK_SECRET: 'CF_RZP_WEBHOOK_SECRET',
    };

    const origFetch = globalThis.fetch;

    try {
      // 1. Capabilities confirm Zero OTP, Admin-Assisted Recovery, disabled Razorpay, and ready LiveKit & Resend
      const capsRes = await callCf(env, 'GET', '/api/auth/capabilities');
      assert.equal(capsRes.status, 200);
      const caps = (await capsRes.json()) as {
        otpAuthDisabled: boolean;
        adminAssistedResetEnabled: boolean;
        smsOtpConfigured: boolean;
        razorpayEnabled: boolean;
        livekitEnabled: boolean;
        emailNotificationsConfigured: boolean;
      };
      assert.equal(caps.otpAuthDisabled, true);
      assert.equal(caps.adminAssistedResetEnabled, true);
      assert.equal(caps.smsOtpConfigured, false);
      assert.equal(caps.razorpayEnabled, false);
      assert.equal(caps.livekitEnabled, true);
      assert.equal(caps.emailNotificationsConfigured, true);

      // Legacy OTP routes permanently disabled (410 Gone)
      const otpDisabledRes = await callCf(env, 'POST', '/api/auth/student/send-otp', {
        body: { phoneNumber: '9876543210', countryCode: '+91', purpose: 'student_register' },
      });
      assert.equal(otpDisabledRes.status, 410);

      // Non-local HTTP submission rejected on password route (403)
      const insecureCf = await onRequest({
        request: new Request('http://eri-darbhanga.pages.dev/api/auth/admin/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-proto': 'http' },
          body: JSON.stringify({ phoneNumber: '7319785754', password: 'AdminPass@2026', confirmPassword: 'AdminPass@2026' }),
        }),
        env,
        params: { route: ['auth', 'admin', 'setup'] },
      });
      assert.equal(insecureCf.status, 403);

      // 2. Super Admin setup sets HttpOnly eri_session + eri_csrf cookies and stores Argon2id hash
      const setupRes = await callCf(env, 'POST', '/api/auth/admin/setup', {
        body: {
          phoneNumber: '7319785754',
          countryCode: '+91',
          fullName: 'Chand Sir CF',
          password: 'AdminPass@2026',
          confirmPassword: 'AdminPass@2026',
        },
      });
      assert.equal(setupRes.status, 201);
      const setCookie = setupRes.headers.get('set-cookie') || '';
      assert.ok(setCookie.includes('eri_session='));
      assert.ok(setCookie.includes('eri_csrf='));
      assert.ok(setCookie.includes('HttpOnly'));
      const setupJson = (await setupRes.json()) as { token: string; csrfToken: string; user: { role: string } };
      assert.equal(setupJson.user.role, 'admin');

      const adminHashRow = await db
        .prepare('SELECT password_hash FROM auth_accounts WHERE uid = ?')
        .bind('admin_super_7319785754')
        .first<{ password_hash: string }>();
      assert.ok(adminHashRow?.password_hash.startsWith('$argon2id$'));

      // 3. Direct student password registration (no OTP), CSRF enforcement, change-password & PBKDF2 upgrade
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === 'https://api.resend.com/domains') {
          return new Response(JSON.stringify({ data: [{ name: 'eri.edu.in', status: 'verified' }] }), { status: 200 });
        }
        if (url === 'https://api.resend.com/emails') {
          return new Response(JSON.stringify({ id: 're_cf_msg_101' }), { status: 200 });
        }
        if (url.startsWith('https://graph.facebook.com/v21.0/9988776655?')) {
          return new Response(JSON.stringify({ id: '9988776655', verified_name: 'ERI Official' }), { status: 200 });
        }
        if (url === 'https://graph.facebook.com/v21.0/9988776655/messages') {
          return new Response(JSON.stringify({ messages: [{ id: 'wamid.cf.7788' }] }), { status: 200 });
        }
        if (url.startsWith('https://eri-edge.livekit.cloud')) {
          return new Response('', { status: 200 });
        }
        if (url.startsWith('https://generativelanguage.googleapis.com/')) {
          return new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash' }] }), { status: 200 });
        }
        if (url.startsWith('https://www.googleapis.com/service_accounts/v1/jwk/')) {
          return new Response(JSON.stringify({ keys: [{ kid: 'cf_k1' }] }), { status: 200 });
        }
        if (url === 'https://api.razorpay.com/v1/orders') {
          return new Response(JSON.stringify({ id: 'order_cf_555', amount: 150000, currency: 'INR' }), { status: 200 });
        }
        return origFetch(input);
      }) as typeof fetch;

      const regRes = await callCf(env, 'POST', '/api/auth/student/register', {
        body: {
          fullName: 'Priya Edge Student',
          phoneNumber: '9876543210',
          countryCode: '+91',
          guardianName: 'Ramesh Kumar',
          classId: 'Class 12',
          subject: 'Biology',
          branchId: 'sobhan',
          password: 'EdgePass@2026',
          confirmPassword: 'EdgePass@2026',
        },
      });
      assert.equal(regRes.status, 201);
      const regText = await regRes.text();
      assert.ok(!regText.includes('password_hash'));
      assert.ok(!regText.includes('EdgePass@2026'));
      const regJson = JSON.parse(regText) as { token: string; csrfToken: string; user: { uid: string } };

      // Cookie-based change-password without CSRF fails 403; with CSRF succeeds 200 & revokes old token
      const stuCookieHeader = `eri_session=${encodeURIComponent(regJson.token)}; eri_csrf=${encodeURIComponent(regJson.csrfToken)}`;
      const csrfFailRes = await callCf(env, 'POST', '/api/auth/change-password', {
        headers: { Cookie: stuCookieHeader },
        body: {
          currentPassword: 'EdgePass@2026',
          newPassword: 'EdgePassNew@2026',
          confirmPassword: 'EdgePassNew@2026',
        },
      });
      assert.equal(csrfFailRes.status, 403);

      const csrfOkRes = await callCf(env, 'POST', '/api/auth/change-password', {
        headers: { Cookie: stuCookieHeader, 'X-CSRF-Token': regJson.csrfToken },
        body: {
          currentPassword: 'EdgePass@2026',
          newPassword: 'EdgePassNew@2026',
          confirmPassword: 'EdgePassNew@2026',
        },
      });
      assert.equal(csrfOkRes.status, 200);

      const postRevoke = await callCf(env, 'GET', '/api/student/me', {
        headers: { Authorization: `Bearer ${regJson.token}` },
      });
      assert.equal(postRevoke.status, 401);

      // Re-login with new password
      const stuLogin = await callCf(env, 'POST', '/api/auth/student/login', {
        body: { phoneNumber: '9876543210', countryCode: '+91', password: 'EdgePassNew@2026' },
      });
      assert.equal(stuLogin.status, 200);
      const stuJson = (await stuLogin.json()) as { token: string };

      // Seed legacy PBKDF2 account in D1 and confirm login transparently upgrades hash to $argon2id$
      const legacyHash = await hashPasswordPbkdf2('EdgeLegacy@2026');
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO auth_accounts (
            uid, student_id, full_name, phone_e164, country_code, email, password_hash,
            role, permissions_json, branch_id, branch_scope, curriculum, registration_method,
            phone_verified, email_verified, admission_status, account_status, token_version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '+91', NULL, ?, 'student', '["view_self_profile"]', 'sobhan', 'none', 'cbse', 'legacy', 0, 0, 'Admitted', 'active', 1, ?, ?)`
        )
        .bind('stu_cf_legacy', 'ERI-CF-LEG', 'CF Legacy Student', '+919111122222', legacyHash, nowIso, nowIso)
        .run();

      const legacyLogin = await callCf(env, 'POST', '/api/auth/student/login', {
        body: { phoneNumber: '9111122222', countryCode: '+91', password: 'EdgeLegacy@2026' },
      });
      assert.equal(legacyLogin.status, 200);
      const upgradedRow = await db
        .prepare('SELECT password_hash FROM auth_accounts WHERE uid = ?')
        .bind('stu_cf_legacy')
        .first<{ password_hash: string }>();
      assert.ok(upgradedRow?.password_hash.startsWith('$argon2id$'));

      // Progressive lockout on 5 failed logins -> 429
      for (let i = 0; i < 5; i += 1) {
        const failRes = await callCf(env, 'POST', '/api/auth/student/login', {
          body: { phoneNumber: '9111122222', countryCode: '+91', password: 'WrongPassword@1' },
        });
        assert.equal(failRes.status, 401);
      }
      const lockedRes = await callCf(env, 'POST', '/api/auth/student/login', {
        body: { phoneNumber: '9111122222', countryCode: '+91', password: 'EdgeLegacy@2026' },
      });
      assert.equal(lockedRes.status, 429);

      // Passwordless teacher creation + onboarding + branch-scoped roster
      const badTeacher = await callCf(env, 'POST', '/api/admin/teachers', {
        headers: { Authorization: `Bearer ${setupJson.token}` },
        body: { fullName: 'Faculty Bad', email: 'bad.faculty@eri.edu.in', password: 'NeverSetByAdmin@1' },
      });
      assert.equal(badTeacher.status, 400);

      const goodTeacher = await callCf(env, 'POST', '/api/admin/teachers', {
        headers: { Authorization: `Bearer ${setupJson.token}` },
        body: { fullName: 'Faculty Edge', email: 'faculty.edge@eri.edu.in', branchId: 'sobhan', subject: 'Biology' },
      });
      assert.equal(goodTeacher.status, 201);
      const tCreated = (await goodTeacher.json()) as { onboardingToken: string };

      const tComplete = await callCf(env, 'POST', '/api/auth/password-reset/complete', {
        body: {
          resetToken: tCreated.onboardingToken,
          newPassword: 'FacultyEdgePass@2026',
          confirmPassword: 'FacultyEdgePass@2026',
        },
      });
      assert.equal(tComplete.status, 200);

      const tLogin = await callCf(env, 'POST', '/api/auth/teacher/login', {
        body: { identifier: 'faculty.edge@eri.edu.in', password: 'FacultyEdgePass@2026' },
      });
      assert.equal(tLogin.status, 200);
      const tToken = ((await tLogin.json()) as { token: string }).token;

      const tRoster = await callCf(env, 'GET', '/api/teacher/students', {
        headers: { Authorization: `Bearer ${tToken}` },
      });
      assert.equal(tRoster.status, 200);
      const tRosterText = await tRoster.text();
      assert.ok(!tRosterText.includes('password_hash'));
      assert.ok(!tRosterText.includes('+919876543210'));

      // Admin-assisted password reset request -> approve -> complete
      const reqReset = await callCf(env, 'POST', '/api/auth/password-reset/request', {
        body: { identifier: '9876543210', countryCode: '+91', note: 'Parent phone verified' },
      });
      assert.equal(reqReset.status, 200);

      const listResets = await callCf(env, 'GET', '/api/admin/password-resets', {
        headers: { Authorization: `Bearer ${setupJson.token}` },
      });
      assert.equal(listResets.status, 200);
      const listJson = (await listResets.json()) as { requests: Array<{ request_id: string; status: string }> };
      const pending = listJson.requests.find((r) => r.status === 'pending');
      assert.ok(pending);

      const approveReset = await callCf(env, 'POST', `/api/admin/password-resets/${pending.request_id}/approve`, {
        headers: { Authorization: `Bearer ${setupJson.token}` },
      });
      assert.equal(approveReset.status, 200);
      const approvedBody = (await approveReset.json()) as { resetToken: string };

      const completeReset = await callCf(env, 'POST', '/api/auth/password-reset/complete', {
        body: {
          resetToken: approvedBody.resetToken,
          newPassword: 'EdgeStudentRecovered@2026',
          confirmPassword: 'EdgeStudentRecovered@2026',
        },
      });
      assert.equal(completeReset.status, 200);

      // Old student token revoked -> refresh login for downstream service tests
      assert.equal(
        (
          await callCf(env, 'GET', '/api/student/me', {
            headers: { Authorization: `Bearer ${stuJson.token}` },
          })
        ).status,
        401
      );
      const freshStuLogin = await callCf(env, 'POST', '/api/auth/student/login', {
        body: { phoneNumber: '9876543210', countryCode: '+91', password: 'EdgeStudentRecovered@2026' },
      });
      assert.equal(freshStuLogin.status, 200);
      const freshStuToken = ((await freshStuLogin.json()) as { token: string }).token;

      // 4. Admin health probe verifies all services without leaking secrets
      assert.equal(
        (
          await callCf(env, 'POST', '/api/admin/integrations/health/probe', {
            headers: { Authorization: `Bearer ${freshStuToken}` },
          })
        ).status,
        403
      );

      const probeRes = await callCf(env, 'POST', '/api/admin/integrations/health/probe', {
        headers: { Authorization: `Bearer ${setupJson.token}` },
      });
      assert.equal(probeRes.status, 200);
      const probeText = await probeRes.text();
      for (const secret of [
        're_cf_secret_key',
        'EAAG_cf_secret_wa_token',
        'LKCFSecret_SuperLong_2026',
        'AIza_cf_secret_gemini',
        'CF_TWILIO_SECRET',
        'CF_MSG91_SECRET',
        'CF_RZP_SECRET',
        'CF_RZP_WEBHOOK_SECRET',
      ]) {
        assert.ok(!probeText.includes(secret), `Cloudflare health probe leaked secret: ${secret}`);
      }
      const probeData = JSON.parse(probeText) as {
        runtime: string;
        services: Array<{ id: string; operational: string }>;
      };
      assert.equal(probeData.runtime, 'cloudflare-pages-functions');
      assert.equal(probeData.services.find((s) => s.id === 'database')?.operational, 'operational');
      assert.equal(probeData.services.find((s) => s.id === 'resend')?.operational, 'operational');
      assert.equal(probeData.services.find((s) => s.id === 'whatsapp')?.operational, 'operational');
      assert.equal(probeData.services.find((s) => s.id === 'livekit')?.operational, 'operational');
      assert.equal(probeData.services.find((s) => s.id === 'razorpay')?.operational, 'disabled');

      // 5. Resend admin test email & WhatsApp dispatch confirmation
      const emailTest = await callCf(env, 'POST', '/api/admin/email/test', {
        headers: { Authorization: `Bearer ${setupJson.token}` },
      });
      assert.equal(emailTest.status, 200);
      assert.equal(((await emailTest.json()) as { messageId: string }).messageId, 're_cf_msg_101');

      const waOk = await callCf(env, 'POST', '/api/whatsapp/dispatch', {
        headers: { Authorization: `Bearer ${setupJson.token}` },
        body: { toPhone: '919876543210', message: 'Admission approved' },
      });
      assert.equal(waOk.status, 200);
      assert.equal(((await waOk.json()) as { messageId: string }).messageId, 'wamid.cf.7788');

      // 6. LiveKit Edge Web Crypto HS256 JWT minting
      const lkRes = await callCf(env, 'POST', '/api/livekit/token', {
        headers: { Authorization: `Bearer ${freshStuToken}` },
        body: { roomName: 'class-12-bio' },
      });
      assert.equal(lkRes.status, 200);
      const lkJson = (await lkRes.json()) as { token: string; canPublish: boolean };
      assert.equal(lkJson.canPublish, false);
      const [h, p, s] = lkJson.token.split('.');
      const checkSig = crypto
        .createHmac('sha256', env.LIVEKIT_API_SECRET!)
        .update(`${h}.${p}`)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      assert.equal(s, checkSig);

      // 7. Optional Razorpay stays 503 when disabled, persists order & webhook when RAZORPAY_ENABLED='true'
      assert.equal(
        (
          await callCf(env, 'POST', '/api/payments/razorpay/create-order', {
            headers: { Authorization: `Bearer ${freshStuToken}` },
            body: { amountInr: 1500 },
          })
        ).status,
        503
      );

      env.RAZORPAY_ENABLED = 'true';
      const rzpOrderRes = await callCf(env, 'POST', '/api/payments/razorpay/create-order', {
        headers: { Authorization: `Bearer ${freshStuToken}` },
        body: { amountInr: 1500 },
      });
      assert.equal(rzpOrderRes.status, 200);
      const rzpOrder = (await rzpOrderRes.json()) as { order: { id: string } };
      assert.equal(rzpOrder.order.id, 'order_cf_555');

      const sigValid = crypto
        .createHmac('sha256', env.RAZORPAY_KEY_SECRET!)
        .update('order_cf_555|pay_cf_1')
        .digest('hex');
      const verifyPayRes = await callCf(env, 'POST', '/api/payments/razorpay/verify-signature', {
        headers: { Authorization: `Bearer ${freshStuToken}` },
        body: { razorpay_order_id: 'order_cf_555', razorpay_payment_id: 'pay_cf_1', razorpay_signature: sigValid },
      });
      assert.equal(verifyPayRes.status, 200);

      const whBody = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_cf_1', order_id: 'order_cf_555' } } },
      });
      const whSig = crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET!).update(whBody).digest('hex');
      const whRes = await callCf(env, 'POST', '/api/payments/razorpay/webhook', {
        headers: { 'x-razorpay-signature': whSig },
        rawBody: whBody,
      });
      assert.equal(whRes.status, 200);

      const savedOrder = await db
        .prepare('SELECT status, signature_verified, payment_id FROM payment_orders WHERE order_id = ?')
        .bind('order_cf_555')
        .first<{ status: string; signature_verified: number; payment_id: string }>();
      assert.equal(savedOrder?.status, 'paid');
      assert.equal(savedOrder?.signature_verified, 1);
      assert.equal(savedOrder?.payment_id, 'pay_cf_1');

      // 8. D1 rate limiter enforces 429 after maxRequests across password-reset requests
      let gotRateLimited = false;
      for (let i = 0; i < 6; i += 1) {
        const res = await callCf(env, 'POST', '/api/auth/password-reset/request', {
          headers: { 'cf-connecting-ip': '203.0.113.77' },
          body: { identifier: `987650000${i}`, countryCode: '+91' },
        });
        if (res.status === 429) {
          gotRateLimited = true;
          assert.ok(Number(res.headers.get('retry-after')) >= 1);
          break;
        }
      }
      assert.equal(gotRateLimited, true);
      const rateRow = await db
        .prepare('SELECT hits_json FROM rate_limits WHERE bucket_key = ?')
        .bind('pwr_request:203.0.113.77')
        .first<{ hits_json: string }>();
      assert.equal(JSON.parse(rateRow?.hits_json || '[]').length, 5);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
