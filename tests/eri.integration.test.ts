import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { createServerApp, verifyRazorpayHmac } from '../server';
import { hashPasswordPbkdf2 } from '../functions/_lib/security';
import { resolveFeatureAccess } from '../src/services/accessService';
import { AccessMode, FeatureKey, UserAccountProfile } from '../src/types';

const BASE_USER: UserAccountProfile = {
  uid: 'stu_1042',
  email: 'aarav@example.com',
  displayName: 'Aarav Kumar',
  role: 'student',
  curriculum: 'cbse',
  branchId: 'sobhan',
  batchId: 'Bio-A',
  timezone: 'IST',
  accountStatus: 'active',
  enrollmentStatus: 'pending_review',
  emailVerified: true,
};

const DEFAULT_CONFIG: Record<FeatureKey, AccessMode> = {
  notes: 'free',
  tests: 'paid',
  live: 'paid',
  labs: 'free',
  videos: 'paid',
  recordings: 'locked',
};

describe('Phase 4 — Central Feature Access Resolver', () => {
  it('allows free modules and blocks locked modules regardless of enrollment', () => {
    const notes = resolveFeatureAccess({
      featureKey: 'notes',
      globalConfig: DEFAULT_CONFIG,
      user: BASE_USER,
    });
    assert.equal(notes.allowed, true);
    assert.equal(notes.status, 'free');

    const recordings = resolveFeatureAccess({
      featureKey: 'recordings',
      globalConfig: DEFAULT_CONFIG,
      user: { ...BASE_USER, enrollmentStatus: 'enrolled' },
    });
    assert.equal(recordings.allowed, false);
    assert.equal(recordings.status, 'locked');
  });

  it('requires enrollment for paid modules unless admin_granted or purchased', () => {
    const unpaidTests = resolveFeatureAccess({
      featureKey: 'tests',
      globalConfig: DEFAULT_CONFIG,
      user: BASE_USER,
    });
    assert.equal(unpaidTests.allowed, false);
    assert.equal(unpaidTests.status, 'paid');

    const enrolledTests = resolveFeatureAccess({
      featureKey: 'tests',
      globalConfig: DEFAULT_CONFIG,
      user: { ...BASE_USER, enrollmentStatus: 'enrolled' },
    });
    assert.equal(enrolledTests.allowed, true);
    assert.equal(enrolledTests.status, 'purchased');

    const grantedTests = resolveFeatureAccess({
      featureKey: 'tests',
      globalConfig: DEFAULT_CONFIG,
      user: BASE_USER,
      grants: [
        {
          grantId: 'g1',
          studentUid: 'stu_1042',
          resourceId: 'tests',
          resourceType: 'test',
          status: 'admin_granted',
          grantedBy: 'admin_1',
        },
      ],
    });
    assert.equal(grantedTests.allowed, true);
    assert.equal(grantedTests.status, 'admin_granted');
  });

  it('rejects expired access grants', () => {
    const expired = resolveFeatureAccess({
      featureKey: 'tests',
      globalConfig: DEFAULT_CONFIG,
      user: BASE_USER,
      grants: [
        {
          grantId: 'g_exp',
          studentUid: 'stu_1042',
          resourceId: 'tests',
          resourceType: 'test',
          status: 'purchased',
          grantedBy: 'admin_1',
          expiresAt: '2020-01-01T00:00:00.000Z',
        },
      ],
    });
    assert.equal(expired.allowed, false);
    assert.equal(expired.status, 'expired');
  });
});

describe('Phase 9 — Razorpay HMAC Verification & Disabled-in-Phase-2 Guards', () => {
  it('validates authentic HMAC-SHA256 Razorpay webhook signatures and rejects forged ones', () => {
    const secret = 'test_webhook_secret_123';
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1' } } } });
    const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');

    assert.equal(verifyRazorpayHmac(body, sig, secret), true);
    assert.equal(verifyRazorpayHmac(body, '0'.repeat(sig.length), secret), false);
    assert.equal(verifyRazorpayHmac(body, sig, 'wrong_secret'), false);
  });

  it('enforces Bearer / session auth on protected routes and disables Razorpay in Phase 2', async () => {
    const app = createServerApp({ dbPath: ':memory:' });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthData = (await healthRes.json()) as { status: string };
      assert.equal(healthData.status, 'ok');

      const capRes = await fetch(`${baseUrl}/api/auth/capabilities`);
      assert.equal(capRes.status, 200);
      const capData = (await capRes.json()) as { razorpayEnabled: boolean };
      assert.equal(capData.razorpayEnabled, false);

      const aiRes = await fetch(`${baseUrl}/api/ai/generate-questions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: 'Biology', topic: 'Heart' }),
      });
      assert.equal(aiRes.status, 401);

      const waRes = await fetch(`${baseUrl}/api/whatsapp/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toPhone: '9835244120', message: 'Test' }),
      });
      assert.equal(waRes.status, 401);

      const rzpRes = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountInr: 2500 }),
      });
      assert.equal(rzpRes.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Module 11 — Strict Password Privacy, Argon2id Auth, Admin Recovery & Teacher RBAC', () => {
  it('enforces 410 on OTP routes, HTTPS & CSRF guards, Argon2id + legacy upgrades, lockouts, change-password, recovery & teacher onboarding', async () => {
    const tmpDbPath = path.join(os.tmpdir(), `eri-auth-test-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`);
    const app = createServerApp({ dbPath: tmpDbPath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Capabilities advertise Zero OTP & Admin-Assisted Recovery
      const capRes = await fetch(`${baseUrl}/api/auth/capabilities`);
      assert.equal(capRes.status, 200);
      const capData = (await capRes.json()) as {
        otpAuthDisabled: boolean;
        adminAssistedResetEnabled: boolean;
        smsOtpConfigured: boolean;
      };
      assert.equal(capData.otpAuthDisabled, true);
      assert.equal(capData.adminAssistedResetEnabled, true);
      assert.equal(capData.smsOtpConfigured, false);

      // All 6 legacy OTP endpoints return 410 Gone
      for (const otpRoute of [
        '/api/auth/admin/forgot-password',
        '/api/auth/admin/reset-password',
        '/api/auth/student/send-otp',
        '/api/auth/student/verify-otp',
        '/api/auth/student/forgot-password',
        '/api/auth/student/reset-password',
      ]) {
        const res = await fetch(`${baseUrl}${otpRoute}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: '9876543210', countryCode: '+91' }),
        });
        assert.equal(res.status, 410, `Expected 410 Gone on legacy OTP route ${otpRoute}`);
      }

      // 2. Non-local HTTP rejection (403) vs localhost acceptance
      const insecureHttpRes = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Host: 'eri.edu.in',
          'X-Forwarded-Host': 'eri.edu.in',
          'X-Forwarded-Proto': 'http',
        },
        body: JSON.stringify({ phoneNumber: '7319785754', password: 'AdminPass@2026' }),
      });
      assert.equal(insecureHttpRes.status, 403);

      // 3. Initial admin status false, unauthorized setup 403, authorized Super Admin setup 201
      const st1 = (await (await fetch(`${baseUrl}/api/auth/admin/status`)).json()) as { initialized: boolean };
      assert.equal(st1.initialized, false);

      const nonAuthSetup = await fetch(`${baseUrl}/api/auth/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: '9999999999',
          countryCode: '+91',
          fullName: 'Fake Admin',
          password: 'Password@123',
          confirmPassword: 'Password@123',
        }),
      });
      assert.equal(nonAuthSetup.status, 403);

      const setupRes = await fetch(`${baseUrl}/api/auth/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: '7319785754',
          countryCode: '+91',
          fullName: 'Chand Sir Admin',
          password: 'AdminPass@2026',
          confirmPassword: 'AdminPass@2026',
        }),
      });
      assert.equal(setupRes.status, 201);
      const setupRawText = await setupRes.text();
      assert.ok(!setupRawText.includes('AdminPass@2026'));
      assert.ok(!setupRawText.includes('$argon2id$'));
      const setupData = JSON.parse(setupRawText) as {
        token: string;
        csrfToken: string;
        user: { role: string; permissions: string[] };
      };
      assert.equal(setupData.user.role, 'admin');
      assert.deepEqual(setupData.user.permissions, ['*']);

      const setCookies = setupRes.headers.getSetCookie?.() || [setupRes.headers.get('set-cookie') || ''];
      const cookieHeader = setCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
      assert.ok(cookieHeader.includes('eri_session='));
      assert.ok(cookieHeader.includes('eri_csrf='));

      // Duplicate admin setup rejected (409)
      const dupSetup = await fetch(`${baseUrl}/api/auth/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: '7319785754',
          countryCode: '+91',
          fullName: 'Duplicate',
          password: 'AdminPass@2026',
          confirmPassword: 'AdminPass@2026',
        }),
      });
      assert.equal(dupSetup.status, 409);

      // 4. CSRF enforcement on cookie-authenticated mutations
      const csrfFail = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
        },
        body: JSON.stringify({
          currentPassword: 'AdminPass@2026',
          newPassword: 'AdminPassChanged@2026',
          confirmPassword: 'AdminPassChanged@2026',
        }),
      });
      assert.equal(csrfFail.status, 403);

      // Wrong current password rejected (401) even with valid CSRF
      const wrongCurPass = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          'X-CSRF-Token': setupData.csrfToken,
        },
        body: JSON.stringify({
          currentPassword: 'WrongCurrent@1',
          newPassword: 'AdminPassChanged@2026',
          confirmPassword: 'AdminPassChanged@2026',
        }),
      });
      assert.equal(wrongCurPass.status, 401);

      // Valid change-password succeeds & revokes prior Bearer token
      const changePassOk = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          'X-CSRF-Token': setupData.csrfToken,
        },
        body: JSON.stringify({
          currentPassword: 'AdminPass@2026',
          newPassword: 'AdminPassChanged@2026',
          confirmPassword: 'AdminPassChanged@2026',
        }),
      });
      assert.equal(changePassOk.status, 200);
      const changedData = (await changePassOk.json()) as { token: string; sessionsRevoked: boolean };
      assert.equal(changedData.sessionsRevoked, true);

      const oldTokenCheck = await fetch(`${baseUrl}/api/admin/notifications`, {
        headers: { Authorization: `Bearer ${setupData.token}` },
      });
      assert.equal(oldTokenCheck.status, 401);

      const newTokenCheck = await fetch(`${baseUrl}/api/admin/notifications`, {
        headers: { Authorization: `Bearer ${changedData.token}` },
      });
      assert.equal(newTokenCheck.status, 200);

      // 5. Verify DB stores Argon2id hash and upgrades legacy PBKDF2 & bcrypt hashes on login
      const dbInspect = new DatabaseSync(tmpDbPath);
      const adminRow = dbInspect
        .prepare('SELECT password_hash FROM auth_accounts WHERE uid = ?')
        .get('admin_super_7319785754') as { password_hash: string };
      assert.ok(adminRow.password_hash.startsWith('$argon2id$'));

      const pbkdf2Legacy = await hashPasswordPbkdf2('LegacyPbkdf2@2026');
      const nowIso = new Date().toISOString();
      dbInspect
        .prepare(
          `INSERT INTO auth_accounts (
            uid, student_id, full_name, phone_e164, country_code, email, password_hash,
            role, permissions_json, branch_id, branch_scope, curriculum, registration_method,
            phone_verified, email_verified, admission_status, account_status, token_version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '+91', NULL, ?, 'student', '["view_self_profile"]', 'sobhan', 'none', 'cbse', 'legacy', 0, 0, 'Admitted', 'active', 1, ?, ?)`
        )
        .run('stu_legacy_pbkdf2', 'ERI-LEG-01', 'Legacy PBKDF2 Student', '+919000011111', pbkdf2Legacy, nowIso, nowIso);

      const bcryptLegacy = await bcrypt.hash('LegacyBcrypt@2026', 8);
      dbInspect
        .prepare(
          `INSERT INTO auth_accounts (
            uid, student_id, full_name, phone_e164, country_code, email, password_hash,
            role, permissions_json, branch_id, branch_scope, curriculum, registration_method,
            phone_verified, email_verified, admission_status, account_status, token_version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '+91', NULL, ?, 'student', '["view_self_profile"]', 'sobhan', 'none', 'cbse', 'legacy', 0, 0, 'Admitted', 'active', 1, ?, ?)`
        )
        .run('stu_legacy_bcrypt', 'ERI-LEG-02', 'Legacy Bcrypt Student', '+919000022222', bcryptLegacy, nowIso, nowIso);

      const pbkLogin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9000011111', countryCode: '+91', password: 'LegacyPbkdf2@2026' }),
      });
      assert.equal(pbkLogin.status, 200);
      const upgradedPbk = dbInspect
        .prepare('SELECT password_hash FROM auth_accounts WHERE uid = ?')
        .get('stu_legacy_pbkdf2') as { password_hash: string };
      assert.ok(upgradedPbk.password_hash.startsWith('$argon2id$'));

      const bcryptLogin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9000022222', countryCode: '+91', password: 'LegacyBcrypt@2026' }),
      });
      assert.equal(bcryptLogin.status, 200);
      const upgradedBcrypt = dbInspect
        .prepare('SELECT password_hash FROM auth_accounts WHERE uid = ?')
        .get('stu_legacy_bcrypt') as { password_hash: string };
      assert.ok(upgradedBcrypt.password_hash.startsWith('$argon2id$'));
      dbInspect.close();

      // 6. Progressive lockout after 5 failed attempts -> 429 + Retry-After
      for (let i = 0; i < 5; i += 1) {
        const failAttempt = await fetch(`${baseUrl}/api/auth/student/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: '9000011111', countryCode: '+91', password: 'WrongPassword@99' }),
        });
        assert.equal(failAttempt.status, 401);
      }
      const lockedAttempt = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9000011111', countryCode: '+91', password: 'LegacyPbkdf2@2026' }),
      });
      assert.equal(lockedAttempt.status, 429);
      assert.ok(Number(lockedAttempt.headers.get('retry-after')) >= 1);

      // 7. Passwordless Teacher Onboarding, RBAC, Permissions & Branch-Scoped Roster
      const rejectAdminAssignedPass = await fetch(`${baseUrl}/api/admin/teachers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${changedData.token}` },
        body: JSON.stringify({
          fullName: 'Dr. Test Faculty',
          email: 'faculty.sobhan@eri.edu.in',
          branchId: 'sobhan',
          password: 'AdminShouldNeverSetThis@1',
        }),
      });
      assert.equal(rejectAdminAssignedPass.status, 400);

      const createTeacherRes = await fetch(`${baseUrl}/api/admin/teachers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${changedData.token}` },
        body: JSON.stringify({
          fullName: 'Prof. Yusuf Khan',
          email: 'yusuf.sobhan@eri.edu.in',
          phoneNumber: '9811122233',
          subject: 'Chemistry & Biology',
          branchId: 'sobhan',
        }),
      });
      assert.equal(createTeacherRes.status, 201);
      const teacherCreated = (await createTeacherRes.json()) as {
        teacher: { uid: string; hasPasswordSet: boolean };
        onboardingToken: string;
        onboardingPath: string;
      };
      assert.equal(teacherCreated.teacher.hasPasswordSet, false);
      assert.ok(teacherCreated.onboardingPath.startsWith('/#/login?resetToken='));

      // Teacher cannot login before completing onboarding password setup
      const preSetupLogin = await fetch(`${baseUrl}/api/auth/teacher/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'yusuf.sobhan@eri.edu.in', password: 'TeacherPass@2026' }),
      });
      assert.equal(preSetupLogin.status, 403);

      // Teacher completes self-chosen password via single-use onboarding link
      const completeOnboard = await fetch(`${baseUrl}/api/auth/password-reset/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken: teacherCreated.onboardingToken,
          newPassword: 'TeacherPass@2026',
          confirmPassword: 'TeacherPass@2026',
        }),
      });
      assert.equal(completeOnboard.status, 200);

      // Replay fails (single-use)
      const replayOnboard = await fetch(`${baseUrl}/api/auth/password-reset/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken: teacherCreated.onboardingToken,
          newPassword: 'TeacherPass2@2026',
          confirmPassword: 'TeacherPass2@2026',
        }),
      });
      assert.equal(replayOnboard.status, 400);

      const teacherLogin = await fetch(`${baseUrl}/api/auth/teacher/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'yusuf.sobhan@eri.edu.in', password: 'TeacherPass@2026' }),
      });
      assert.equal(teacherLogin.status, 200);
      const teacherAuth = (await teacherLogin.json()) as { token: string };

      const rosterRes = await fetch(`${baseUrl}/api/teacher/students`, {
        headers: { Authorization: `Bearer ${teacherAuth.token}` },
      });
      assert.equal(rosterRes.status, 200);
      const rosterText = await rosterRes.text();
      assert.ok(!rosterText.includes('password_hash'));
      assert.ok(!rosterText.includes('+919000011111'));
      const rosterJson = JSON.parse(rosterText) as { students: Array<{ branchId: string; fullName: string }> };
      assert.ok(rosterJson.students.every((s) => s.branchId === 'sobhan'));

      // Remove generate_questions permission from teacher -> /api/ai/generate-questions returns 403
      const patchPermRes = await fetch(`${baseUrl}/api/admin/teachers/${teacherCreated.teacher.uid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${changedData.token}` },
        body: JSON.stringify({ permissions: ['view_assigned_students'] }),
      });
      assert.equal(patchPermRes.status, 200);

      const deniedAiRes = await fetch(`${baseUrl}/api/ai/generate-questions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherAuth.token}` },
        body: JSON.stringify({ subject: 'Biology', topic: 'Respiration' }),
      });
      assert.equal(deniedAiRes.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
    }
  });

  it('validates direct student registration, admin-assisted recovery, public enquiry idempotency, notifications & approvals', async () => {
    const app = createServerApp({ dbPath: ':memory:' });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const adminSetup = (await (
        await fetch(`${baseUrl}/api/auth/admin/setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: '7319785754',
            countryCode: '+91',
            fullName: 'Super Admin',
            password: 'AdminPass@2026',
            confirmPassword: 'AdminPass@2026',
          }),
        })
      ).json()) as { token: string };

      // 1. Public enquiry submission + idempotent duplicate protection
      const enqPayload = {
        studentName: 'Rohan Jha',
        phone: '9835200123',
        program: 'Class 11–12 (Biology Wing)',
        branchName: 'Sobhan Branch (Deeh Tola)',
        studyMode: 'Offline Classroom',
      };
      const enq1 = await fetch(`${baseUrl}/api/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enqPayload),
      });
      assert.equal(enq1.status, 201);
      const enq1Data = (await enq1.json()) as { applicationId: string };

      const enq2 = await fetch(`${baseUrl}/api/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enqPayload),
      });
      assert.equal(enq2.status, 200);
      assert.equal(((await enq2.json()) as { deduplicated: boolean }).deduplicated, true);

      // 2. Weak password rejected (400), strong direct Indian Student registration succeeds (201) without OTP
      const weakReg = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ananya Kumari',
          phoneNumber: '9123456780',
          countryCode: '+91',
          guardianName: 'Manoj Kumari',
          classId: 'Class 12',
          subject: 'Biology (Boards + NEET)',
          branchId: 'sobhan',
          password: 'Password123',
          confirmPassword: 'Password123',
        }),
      });
      assert.equal(weakReg.status, 400);

      const regRes = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ananya Kumari',
          phoneNumber: '9123456780',
          countryCode: '+91',
          guardianName: 'Manoj Kumari',
          classId: 'Class 12',
          subject: 'Biology (Boards + NEET)',
          branchId: 'sobhan',
          academicSession: '2026-27',
          password: 'StudentPass@2026',
          confirmPassword: 'StudentPass@2026',
        }),
      });
      assert.equal(regRes.status, 201);
      const regText = await regRes.text();
      assert.ok(!regText.includes('password_hash'), 'API must never leak password_hash');
      assert.ok(!regText.includes('StudentPass@2026'), 'API must never echo plaintext password');
      const regData = JSON.parse(regText) as {
        token: string;
        studentId: string;
        applicationId: string;
        user: { uid: string };
      };

      // Duplicate mobile blocked (409)
      const dupReg = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ananya Clone',
          phoneNumber: '9123456780',
          countryCode: '+91',
          guardianName: 'Manoj',
          classId: 'Class 12',
          subject: 'Biology',
          branchId: 'sobhan',
          password: 'StudentPass@2026',
          confirmPassword: 'StudentPass@2026',
        }),
      });
      assert.equal(dupReg.status, 409);

      // 3. International student Email & Mobile direct-password registration + Admin-Assisted Password Recovery
      const intlReg = await fetch(`${baseUrl}/api/auth/international/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'email',
          fullName: 'Zara Global',
          email: 'zara.global@example.com',
          country: 'United Arab Emirates',
          countryCode: '+971',
          phoneNumber: '501234567',
          classId: 'IGCSE Grade 10',
          subject: 'Biology 0610',
          learningMode: 'Live Interactive Online',
          password: 'IntlPass@2026',
          confirmPassword: 'IntlPass@2026',
        }),
      });
      assert.equal(intlReg.status, 201);
      const intlData = (await intlReg.json()) as {
        token: string;
        applicationId: string;
        user: { branchId: string; role: string };
      };
      assert.equal(intlData.user.branchId, 'online-global');
      assert.equal(intlData.user.role, 'international_student');

      // Non-enumerating password reset request returns identical 200 for existing and unknown accounts
      const resetReqUnknown = await fetch(`${baseUrl}/api/auth/password-reset/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: '9999900000', countryCode: '+91' }),
      });
      assert.equal(resetReqUnknown.status, 200);
      const unknownBody = await resetReqUnknown.text();

      const resetReqValid = await fetch(`${baseUrl}/api/auth/password-reset/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: '9123456780', countryCode: '+91', note: 'Class 12 Biology parent verified' }),
      });
      assert.equal(resetReqValid.status, 200);
      assert.equal(await resetReqValid.text(), unknownBody);

      // Admin inspects reset queue (no reset tokens or hashes exposed) & approves single-use link
      const queueRes = await fetch(`${baseUrl}/api/admin/password-resets`, {
        headers: { Authorization: `Bearer ${adminSetup.token}` },
      });
      assert.equal(queueRes.status, 200);
      const queueRaw = await queueRes.text();
      assert.ok(!queueRaw.includes('token_hash'));
      const queueJson = JSON.parse(queueRaw) as { requests: Array<{ request_id: string; status: string }> };
      const pendingReq = queueJson.requests.find((r) => r.status === 'pending');
      assert.ok(pendingReq);

      const approveResetRes = await fetch(
        `${baseUrl}/api/admin/password-resets/${pendingReq.request_id}/approve`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminSetup.token}` },
        }
      );
      assert.equal(approveResetRes.status, 200);
      const approvedReset = (await approveResetRes.json()) as { resetToken: string; resetPath: string };
      assert.ok(approvedReset.resetPath.startsWith('/#/login?resetToken='));

      const completeResetRes = await fetch(`${baseUrl}/api/auth/password-reset/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken: approvedReset.resetToken,
          newPassword: 'StudentRecovered@2026',
          confirmPassword: 'StudentRecovered@2026',
        }),
      });
      assert.equal(completeResetRes.status, 200);

      // Student's prior token is revoked (401) & old password fails (401); new password works (200)
      const revokedStuCheck = await fetch(`${baseUrl}/api/student/me`, {
        headers: { Authorization: `Bearer ${regData.token}` },
      });
      assert.equal(revokedStuCheck.status, 401);

      const oldPassStu = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9123456780', countryCode: '+91', password: 'StudentPass@2026' }),
      });
      assert.equal(oldPassStu.status, 401);

      const newPassStu = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9123456780', countryCode: '+91', password: 'StudentRecovered@2026' }),
      });
      assert.equal(newPassStu.status, 200);
      const freshStuToken = ((await newPassStu.json()) as { token: string }).token;

      // 4. Student self-only isolation & cross-role RBAC enforcement
      const stuMe = await fetch(`${baseUrl}/api/student/me`, {
        headers: { Authorization: `Bearer ${freshStuToken}` },
      });
      assert.equal(stuMe.status, 200);
      const stuMeData = (await stuMe.json()) as { profile: { uid: string } };
      assert.equal(stuMeData.profile.uid, regData.user.uid);

      const studentAdminAttempt = await fetch(`${baseUrl}/api/admin/notifications`, {
        headers: { Authorization: `Bearer ${freshStuToken}` },
      });
      assert.equal(studentAdminAttempt.status, 403);

      const studentAiAttempt = await fetch(`${baseUrl}/api/ai/generate-questions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${freshStuToken}` },
        body: JSON.stringify({ subject: 'Biology', topic: 'Cell' }),
      });
      assert.equal(studentAiAttempt.status, 403);

      // 5. Admin Notification Center counts, read toggle, convert enquiry, approve & reject
      const notifRes = await fetch(`${baseUrl}/api/admin/notifications`, {
        headers: { Authorization: `Bearer ${adminSetup.token}` },
      });
      assert.equal(notifRes.status, 200);
      const notifData = (await notifRes.json()) as {
        notifications: Array<{ notification_id: string }>;
        counts: { unreadCount: number; newEnquiriesCount: number; pendingApprovalsCount: number };
      };
      assert.ok(notifData.notifications.length >= 4);
      assert.equal(notifData.counts.newEnquiriesCount, 1);

      const markReadRes = await fetch(
        `${baseUrl}/api/admin/notifications/${notifData.notifications[0].notification_id}/read`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
          body: JSON.stringify({ read: true }),
        }
      );
      assert.equal(markReadRes.status, 200);

      const convertRes = await fetch(`${baseUrl}/api/admin/admissions/${enq1Data.applicationId}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({ branchId: 'sobhan', batchId: 'Bio-A' }),
      });
      assert.equal(convertRes.status, 200);
      assert.equal(((await convertRes.json()) as { admissionStatus: string }).admissionStatus, 'Admitted');

      const rejectRes = await fetch(`${baseUrl}/api/admin/admissions/${intlData.applicationId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({ reason: 'Incomplete documents' }),
      });
      assert.equal(rejectRes.status, 200);

      // Rejected student: wrong password returns generic 401 (no status disclosure), correct password returns 403
      const rejectedWrongPass = await fetch(`${baseUrl}/api/auth/international/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'zara.global@example.com', password: 'WrongPassword@1' }),
      });
      assert.equal(rejectedWrongPass.status, 401);

      const rejectedLogin = await fetch(`${baseUrl}/api/auth/international/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'zara.global@example.com', password: 'IntlPass@2026' }),
      });
      assert.equal(rejectedLogin.status, 403);

      // 6. Admin deactivates Indian student -> login blocked (403)
      const deactivateRes = await fetch(`${baseUrl}/api/admin/students/${regData.studentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({ accountStatus: 'suspended', admissionStatus: 'Inactive' }),
      });
      assert.equal(deactivateRes.status, 200);

      const suspendedLogin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9123456780', countryCode: '+91', password: 'StudentRecovered@2026' }),
      });
      assert.equal(suspendedLogin.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Schema & Blueprint Completeness Check', () => {
  it('keeps firebase-blueprint.json synchronized with core firestore.rules collections', () => {
    const blueprint = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
    ) as { firestore: Record<string, unknown> };
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    const expectedPaths = [
      '/users/{userId}',
      '/users/{userId}/private/{docId}',
      '/admins/{userId}',
      '/teachers/{teacherId}',
      '/branches/{branchId}',
      '/students/{studentId}',
      '/featureConfig/{featureKey}',
      '/accessGrants/{grantId}',
      '/pricingPlans/{planId}',
      '/feeRecords/{recordId}',
      '/announcements/{announcementId}',
      '/publicEnquiries/{enquiryId}',
      '/notifications/{notificationId}',
      '/admissionApplications/{applicationId}',
      '/auditLogs/{logId}',
      '/lectures/{lectureId}',
      '/studyMaterials/{materialId}',
      '/assignments/{assignmentId}',
      '/attendance/{attendanceId}',
      '/questionBanks/{questionId}',
      '/examSessions/{sessionId}',
      '/integrityEvents/{eventId}',
      '/studentProgress/{progressId}',
      '/simulations/{simId}',
      '/simulationObservations/{obsId}',
      '/liveRooms/{roomId}/messages/{msgId}',
      '/campaigns/{campaignId}',
      '/payments/{paymentId}',
    ];

    for (const p of expectedPaths) {
      assert.ok(blueprint.firestore[p], `Missing blueprint collection: ${p}`);
      const collectionRoot = p.split('/')[1];
      assert.match(rules, new RegExp(`match /${collectionRoot}`), `Missing rule match for /${collectionRoot}`);
    }
  });
});

describe('Homepage CMS, Sample Test Grading & Admin Content RBAC', () => {
  it('serves verified public site-data without leaking sample answers, grades sample tests, enforces auth & RBAC on CMS routes', async () => {
    const app = createServerApp({ dbPath: ':memory:' });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const origFetch = globalThis.fetch;
    const origTwilioEnabled = process.env.TWILIO_ENABLED;
    const origSid = process.env.TWILIO_ACCOUNT_SID;
    const origTok = process.env.TWILIO_AUTH_TOKEN;
    const origFrom = process.env.TWILIO_FROM_NUMBER;
    let lastSmsOtp = '';
    const uploadedPathsToCleanup: string[] = [];

    try {
      // 1. Public site data loads authentic branches, teachers, posters, courses, notices, and questions without correct_idx
      const siteRes = await origFetch(`${baseUrl}/api/public/site-data`);
      assert.equal(siteRes.status, 200);
      const siteText = await siteRes.text();
      assert.ok(!siteText.includes('correct_idx'), 'Public endpoint must never leak answer key');
      assert.ok(!siteText.includes('correctIdx'), 'Public endpoint must never leak correctIdx');

      const siteData = JSON.parse(siteText) as {
        branches: Array<{ id: string; name: string; mapsUrl: string }>;
        contact: { phonePrimary: string; whatsappNumber: string; email: string };
        posters: Array<{ id: string; title: string }>;
        courses: Array<{ id: string; title: string }>;
        teachers: Array<{ id: string; name: string }>;
        videos: Array<{ id: string; title: string }>;
        announcements: Array<{ id: string; title: string }>;
        sampleTestQuestions: Array<{ id: string; subject: string; prompt: string; options: string[] }>;
      };

      assert.ok(siteData.branches.some((b) => b.name.includes('Sobhan')));
      assert.ok(siteData.branches.some((b) => b.name.includes('Allalpatti')));
      assert.equal(siteData.contact.email, 'educationrevolution90@gmail.com');
      assert.ok(siteData.teachers.some((t) => t.name.includes('Chand')));
      assert.ok(siteData.teachers.some((t) => t.name.toLowerCase().includes('yusuf')));
      assert.ok(siteData.posters.some((p) => p.title.includes('Respiration')));
      assert.ok(siteData.courses.length >= 3);
      assert.ok(siteData.videos.length >= 3);
      assert.ok(siteData.announcements.length >= 3);
      assert.ok(siteData.sampleTestQuestions.length >= 5);

      // 2. Sample test grading works server-side and validates input
      const badSampleRes = await origFetch(`${baseUrl}/api/public/sample-test/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName: 'Test', answers: 'invalid' }),
      });
      assert.equal(badSampleRes.status, 400);

      const sampleAnswers: Record<string, number> = {};
      siteData.sampleTestQuestions.forEach((q) => {
        sampleAnswers[q.id] = 0;
      });
      const sampleRes = await origFetch(`${baseUrl}/api/public/sample-test/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: 'Aarav Scholar',
          classLevel: 'Class 10',
          answers: sampleAnswers,
        }),
      });
      assert.equal(sampleRes.status, 201);
      const sampleBody = (await sampleRes.json()) as {
        attemptId: string;
        score: number;
        maxScore: number;
        percentage: number;
        results: Array<{ id: string; correctIdx: number; explanation: string; isCorrect: boolean }>;
      };
      assert.ok(sampleBody.attemptId.startsWith('st_attempt_'));
      assert.equal(sampleBody.maxScore, siteData.sampleTestQuestions.length);
      assert.equal(sampleBody.results.length, siteData.sampleTestQuestions.length);
      assert.ok(typeof sampleBody.results[0].correctIdx === 'number');
      assert.ok(sampleBody.results[0].explanation.length > 0);

      // 3. Public enquiry persists board & message cleanly
      const enqRes = await origFetch(`${baseUrl}/api/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: 'Meera Kumari',
          phone: '9876501234',
          program: 'Class 10',
          board: 'CBSE',
          branchName: 'Allalpatti Branch',
          message: 'Looking for afternoon Science batch.',
        }),
      });
      assert.equal(enqRes.status, 201);

      // 4. Student learning-access auth gate rejects unauthenticated
      const unauthLearning = await origFetch(`${baseUrl}/api/student/learning-access`);
      assert.equal(unauthLearning.status, 401);

      // Setup Admin & Student for RBAC checks
      const adminSetup = (await (
        await origFetch(`${baseUrl}/api/auth/admin/setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: '7319785754',
            countryCode: '+91',
            fullName: 'Super Admin',
            password: 'AdminPass@2026',
            confirmPassword: 'AdminPass@2026',
          }),
        })
      ).json()) as { token: string };

      const stuReg = (await (
        await origFetch(`${baseUrl}/api/auth/student/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Rahul Student',
            phoneNumber: '9800112233',
            countryCode: '+91',
            guardianName: 'Suresh',
            classId: 'Class 10',
            subject: 'Science & Maths',
            branchId: 'sobhan',
            password: 'StudentPass@2026',
            confirmPassword: 'StudentPass@2026',
          }),
        })
      ).json()) as { token: string };

      // Authenticated student can inspect unlocked modules
      const authLearning = await origFetch(`${baseUrl}/api/student/learning-access`, {
        headers: { Authorization: `Bearer ${stuReg.token}` },
      });
      assert.equal(authLearning.status, 200);
      const authLearningBody = (await authLearning.json()) as { authorized: boolean; unlockedModules: Array<{ id: string }> };
      assert.equal(authLearningBody.authorized, true);
      assert.ok(authLearningBody.unlockedModules.some((m) => m.id === 'videos'));

      // 5. Unauthenticated & Student tokens blocked on Admin CMS endpoints
      const unauthCms = await origFetch(`${baseUrl}/api/admin/site-config/contact`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'hacked@example.com' }),
      });
      assert.equal(unauthCms.status, 401);

      const studentCms = await origFetch(`${baseUrl}/api/admin/content/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuReg.token}` },
        body: JSON.stringify({ title: 'Unauthorized Course' }),
      });
      assert.equal(studentCms.status, 403);

      // 6. Admin CMS validation & CRUD updates reflect immediately on public site-data
      const badBranchUrl = await origFetch(`${baseUrl}/api/admin/site-config/branches`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({
          branches: [
            {
              id: 'sobhan',
              name: 'Sobhan Branch',
              address: 'Sobhan, Darbhanga',
              mapsUrl: 'javascript:alert(1)',
            },
          ],
        }),
      });
      assert.equal(badBranchUrl.status, 400);

      const goodContact = await origFetch(`${baseUrl}/api/admin/site-config/contact`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({
          phonePrimary: '+91 7319785754',
          whatsappNumber: '917319785754',
          email: 'educationrevolution90@gmail.com',
          youtubeUrl: 'https://youtube.com/@educationrevolutioninstitute',
          instagramUrl: 'https://instagram.com/educationrevolutioninstitute',
        }),
      });
      assert.equal(goodContact.status, 200);

      // Reject non-image data URI upload
      const badPoster = await origFetch(`${baseUrl}/api/admin/content/posters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({
          title: 'Invalid Script Upload',
          imageBase64: 'data:text/html;base64,PHNjcmlwdD4=',
        }),
      });
      assert.equal(badPoster.status, 400);

      // Valid PNG 1x1 poster upload persists to /uploads/eri_*.png and can be deleted
      const tinyPngBase64 =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const goodPoster = await origFetch(`${baseUrl}/api/admin/content/posters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({
          title: '2026 Scholarship Notice',
          subtitle: 'Sobhan & Allalpatti Admissions',
          badge: 'Verified Notice',
          imageBase64: tinyPngBase64,
        }),
      });
      assert.equal(goodPoster.status, 201);
      const posterResp = (await goodPoster.json()) as {
        id: string;
        posters: Array<{ id: string; imageUrl: string }>;
      };
      const createdPoster = posterResp.posters.find((p) => p.id === posterResp.id);
      assert.ok(createdPoster && createdPoster.imageUrl.startsWith('/uploads/eri_'));
      uploadedPathsToCleanup.push(path.resolve(process.cwd(), 'public', createdPoster.imageUrl.replace(/^\//, '')));

      const addCourse = await origFetch(`${baseUrl}/api/admin/content/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({
          tag: 'Class 9',
          title: 'Foundation Science Test Batch',
          boards: 'CBSE | BSEB',
          highlights: ['Weekly MCQ Practice', 'Concept Notes'],
        }),
      });
      assert.equal(addCourse.status, 201);
      const courseResp = (await addCourse.json()) as { id: string };

      const addAnn = await origFetch(`${baseUrl}/api/admin/content/announcements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({
          title: 'Sunday Science Doubt Clinic',
          category: 'Campus Notice',
          body: 'Open at Sobhan Campus from 8 AM.',
        }),
      });
      assert.equal(addAnn.status, 201);
      const annResp = (await addAnn.json()) as { id: string };

      // Verify public site-data now includes uploaded/created records
      const updatedSite = (await (await origFetch(`${baseUrl}/api/public/site-data`)).json()) as {
        contact: { youtubeUrl: string; instagramUrl: string };
        posters: Array<{ id: string }>;
        courses: Array<{ id: string }>;
        announcements: Array<{ id: string }>;
      };
      assert.equal(updatedSite.contact.youtubeUrl, 'https://youtube.com/@educationrevolutioninstitute');
      assert.ok(updatedSite.posters.some((p) => p.id === posterResp.id));
      assert.ok(updatedSite.courses.some((c) => c.id === courseResp.id));
      assert.ok(updatedSite.announcements.some((a) => a.id === annResp.id));

      // Cleanup deletes via Admin API
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/admin/content/posters/${posterResp.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${adminSetup.token}` },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/admin/content/courses/${courseResp.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${adminSetup.token}` },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/admin/content/announcements/${annResp.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${adminSetup.token}` },
          })
        ).status,
        200
      );
    } finally {
      globalThis.fetch = origFetch;
      if (origTwilioEnabled) process.env.TWILIO_ENABLED = origTwilioEnabled;
      else delete process.env.TWILIO_ENABLED;
      if (origSid) process.env.TWILIO_ACCOUNT_SID = origSid;
      else delete process.env.TWILIO_ACCOUNT_SID;
      if (origTok) process.env.TWILIO_AUTH_TOKEN = origTok;
      else delete process.env.TWILIO_AUTH_TOKEN;
      if (origFrom) process.env.TWILIO_FROM_NUMBER = origFrom;
      else delete process.env.TWILIO_FROM_NUMBER;
      for (const filePath of uploadedPathsToCleanup) {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Integration Security & Provider Verification (Express Parity)', () => {
  it('enforces disabled-by-default Twilio/MSG91/Razorpay, Admin health RBAC, zero secret leaks, LiveKit JWTs, Resend & WhatsApp confirmation, and optional Razorpay orders', async () => {
    const app = createServerApp({ dbPath: ':memory:' });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const envKeys = [
      'TWILIO_ENABLED',
      'TWILIO_ACCOUNT_SID',
      'TWILIO_AUTH_TOKEN',
      'TWILIO_FROM_NUMBER',
      'MSG91_ENABLED',
      'MSG91_AUTH_KEY',
      'MSG91_TEMPLATE_ID',
      'RESEND_API_KEY',
      'NOTIFY_FROM_EMAIL',
      'ADMIN_ALERT_EMAIL',
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID',
      'LIVEKIT_URL',
      'LIVEKIT_API_KEY',
      'LIVEKIT_API_SECRET',
      'RAZORPAY_ENABLED',
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'GEMINI_API_KEY',
    ] as const;
    const savedEnv: Record<string, string | undefined> = {};
    for (const k of envKeys) savedEnv[k] = process.env[k];
    const origFetch = globalThis.fetch;

    try {
      // 1. Even if Twilio/MSG91/Razorpay keys are populated, they stay disabled unless *_ENABLED === 'true'
      delete process.env.TWILIO_ENABLED;
      process.env.TWILIO_ACCOUNT_SID = 'AC_SECRET_SID';
      process.env.TWILIO_AUTH_TOKEN = 'SECRET_TWILIO_TOK';
      process.env.TWILIO_FROM_NUMBER = '+15005550006';
      delete process.env.MSG91_ENABLED;
      process.env.MSG91_AUTH_KEY = 'SECRET_MSG91_KEY';
      process.env.MSG91_TEMPLATE_ID = 'tmpl_123';
      delete process.env.RAZORPAY_ENABLED;
      process.env.RAZORPAY_KEY_ID = 'rzp_test_key123';
      process.env.RAZORPAY_KEY_SECRET = 'SECRET_RZP_KEY';
      process.env.RAZORPAY_WEBHOOK_SECRET = 'SECRET_RZP_WEBHOOK';
      process.env.RESEND_API_KEY = 're_SECRET_RESEND_KEY';
      process.env.NOTIFY_FROM_EMAIL = 'noreply@eri.edu.in';
      process.env.ADMIN_ALERT_EMAIL = 'educationrevolution90@gmail.com';
      process.env.WHATSAPP_ACCESS_TOKEN = 'EAAG_SECRET_WA_TOKEN';
      process.env.WHATSAPP_PHONE_NUMBER_ID = '1092837465';
      process.env.LIVEKIT_URL = 'wss://eri-classroom.livekit.cloud';
      process.env.LIVEKIT_API_KEY = 'APILiveKitKey';
      process.env.LIVEKIT_API_SECRET = 'SUPER_SECRET_LIVEKIT_SIGNING_KEY';
      process.env.GEMINI_API_KEY = 'AIza_SECRET_GEMINI';

      const smsBlocked = await origFetch(`${baseUrl}/api/auth/student/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '9876543210', countryCode: '+91', purpose: 'student_register' }),
      });
      assert.equal(smsBlocked.status, 410);

      const caps = (await (await origFetch(`${baseUrl}/api/auth/capabilities`)).json()) as {
        smsOtpConfigured: boolean;
        otpAuthDisabled: boolean;
        razorpayEnabled: boolean;
        livekitEnabled: boolean;
      };
      assert.equal(caps.smsOtpConfigured, false);
      assert.equal(caps.otpAuthDisabled, true);
      assert.equal(caps.razorpayEnabled, false);
      assert.equal(caps.livekitEnabled, true);

      // Setup Admin and register an international student for RBAC tests
      const adminSetup = (await (
        await origFetch(`${baseUrl}/api/auth/admin/setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: '7319785754',
            countryCode: '+91',
            fullName: 'Super Admin',
            password: 'AdminPass@2026',
            confirmPassword: 'AdminPass@2026',
          }),
        })
      ).json()) as { token: string };

      const studentSetup = (await (
        await origFetch(`${baseUrl}/api/auth/international/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: 'email',
            fullName: 'Student ProbeCheck',
            email: 'student.probe@example.com',
            country: 'United Kingdom',
            countryCode: '+44',
            phoneNumber: '7700900123',
            classId: 'A-Level',
            subject: 'Biology',
            learningMode: 'Live Interactive Online',
            password: 'StudentPass@2026',
            confirmPassword: 'StudentPass@2026',
          }),
        })
      ).json()) as { token: string; user: { uid: string } };

      // 2. Integration status & Admin health endpoints enforce strict RBAC
      assert.equal((await origFetch(`${baseUrl}/api/integrations/status`)).status, 401);
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/integrations/status`, {
            headers: { Authorization: `Bearer ${studentSetup.token}` },
          })
        ).status,
        403
      );
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/integrations/status`, {
            headers: { Authorization: `Bearer ${adminSetup.token}` },
          })
        ).status,
        200
      );

      assert.equal((await origFetch(`${baseUrl}/api/admin/integrations/health`)).status, 401);
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/admin/integrations/health`, {
            headers: { Authorization: `Bearer ${studentSetup.token}` },
          })
        ).status,
        403
      );

      // Mock outbound provider health & dispatch responses cleanly
      let resendRejectNext = false;
      let waMissingIdNext = false;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'https://api.resend.com/domains') {
          return new Response(JSON.stringify({ data: [{ name: 'eri.edu.in', status: 'verified' }] }), { status: 200 });
        }
        if (url === 'https://api.resend.com/emails') {
          if (resendRejectNext) {
            return new Response(JSON.stringify({ message: 'Domain unverified' }), { status: 422 });
          }
          return new Response(JSON.stringify({ id: 're_email_12345' }), { status: 200 });
        }
        if (url.startsWith('https://graph.facebook.com/v21.0/1092837465?')) {
          return new Response(JSON.stringify({ id: '1092837465', verified_name: 'ERI Darbhanga' }), { status: 200 });
        }
        if (url === 'https://graph.facebook.com/v21.0/1092837465/messages') {
          if (waMissingIdNext) {
            return new Response(JSON.stringify({ messaging_product: 'whatsapp' }), { status: 200 });
          }
          return new Response(JSON.stringify({ messages: [{ id: 'wamid.HBgMOTE=' }] }), { status: 200 });
        }
        if (url.startsWith('https://eri-classroom.livekit.cloud')) {
          return new Response('', { status: 200 });
        }
        if (url.startsWith('https://generativelanguage.googleapis.com/')) {
          return new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash' }] }), { status: 200 });
        }
        if (url.startsWith('https://www.googleapis.com/service_accounts/v1/jwk/')) {
          return new Response(JSON.stringify({ keys: [{ kid: 'k1' }] }), { status: 200 });
        }
        if (url === 'https://api.razorpay.com/v1/orders') {
          return new Response(JSON.stringify({ id: 'order_live_98765', amount: 250000, currency: 'INR' }), { status: 200 });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      const probeRes = await origFetch(`${baseUrl}/api/admin/integrations/health/probe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminSetup.token}` },
      });
      assert.equal(probeRes.status, 200);
      const probeText = await probeRes.text();
      // Ensure no raw secrets leak in health response
      for (const secret of [
        'SECRET_TWILIO_TOK',
        'SECRET_MSG91_KEY',
        'SECRET_RZP_KEY',
        'SECRET_RZP_WEBHOOK',
        're_SECRET_RESEND_KEY',
        'EAAG_SECRET_WA_TOKEN',
        'SUPER_SECRET_LIVEKIT_SIGNING_KEY',
        'AIza_SECRET_GEMINI',
      ]) {
        assert.ok(!probeText.includes(secret), `Health response leaked secret: ${secret}`);
      }
      const probeBody = JSON.parse(probeText) as {
        overall: string;
        services: Array<{ id: string; enabled: boolean; operational: string }>;
      };
      assert.equal(probeBody.services.find((s) => s.id === 'twilio')?.operational, 'disabled');
      assert.equal(probeBody.services.find((s) => s.id === 'msg91')?.operational, 'disabled');
      assert.equal(probeBody.services.find((s) => s.id === 'razorpay')?.operational, 'disabled');
      assert.equal(probeBody.services.find((s) => s.id === 'resend')?.operational, 'operational');
      assert.equal(probeBody.services.find((s) => s.id === 'whatsapp')?.operational, 'operational');
      assert.equal(probeBody.services.find((s) => s.id === 'livekit')?.operational, 'operational');

      // 3. Resend test email verifies provider ID and fails honestly on rejection
      const emailOk = await origFetch(`${baseUrl}/api/admin/email/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminSetup.token}` },
      });
      assert.equal(emailOk.status, 200);
      assert.equal(((await emailOk.json()) as { sent: boolean; messageId: string }).messageId, 're_email_12345');

      resendRejectNext = true;
      const emailFail = await origFetch(`${baseUrl}/api/admin/email/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminSetup.token}` },
      });
      assert.equal(emailFail.status, 502);
      resendRejectNext = false;

      // 4. WhatsApp dispatch restricted to staff/admin & validates confirmed message ID
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/whatsapp/dispatch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentSetup.token}` },
            body: JSON.stringify({ toPhone: '9835244120', message: 'Unauthorized test' }),
          })
        ).status,
        403
      );

      waMissingIdNext = true;
      const waMissing = await origFetch(`${baseUrl}/api/whatsapp/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({ toPhone: '919835244120', message: 'Class update' }),
      });
      assert.equal(waMissing.status, 502);
      waMissingIdNext = false;

      const waOk = await origFetch(`${baseUrl}/api/whatsapp/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({ toPhone: '919835244120', message: 'Class update' }),
      });
      assert.equal(waOk.status, 200);
      assert.equal(((await waOk.json()) as { messageId: string }).messageId, 'wamid.HBgMOTE=');

      // 5. LiveKit token minting enforces auth and assigns host vs student publish privileges
      assert.equal(
        (
          await origFetch(`${baseUrl}/api/livekit/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomName: 'bio-room' }),
          })
        ).status,
        401
      );

      const lkAdminRes = await origFetch(`${baseUrl}/api/livekit/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSetup.token}` },
        body: JSON.stringify({ roomName: 'bio-room' }),
      });
      assert.equal(lkAdminRes.status, 200);
      const lkAdmin = (await lkAdminRes.json()) as { token: string; canPublish: boolean; url: string };
      assert.equal(lkAdmin.canPublish, true);
      assert.equal(lkAdmin.url, 'wss://eri-classroom.livekit.cloud');

      // Verify HS256 JWT signature and claims
      const [hB64, pB64, sigB64] = lkAdmin.token.split('.');
      const expectedSig = crypto
        .createHmac('sha256', process.env.LIVEKIT_API_SECRET!)
        .update(`${hB64}.${pB64}`)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      assert.equal(sigB64, expectedSig);
      const lkAdminClaims = JSON.parse(Buffer.from(pB64, 'base64url').toString('utf8')) as {
        iss: string;
        video: { room: string; canPublish: boolean };
      };
      assert.equal(lkAdminClaims.iss, 'APILiveKitKey');
      assert.equal(lkAdminClaims.video.room, 'bio-room');
      assert.equal(lkAdminClaims.video.canPublish, true);

      const lkStudent = (await (
        await origFetch(`${baseUrl}/api/livekit/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentSetup.token}` },
          body: JSON.stringify({ roomName: 'bio-room' }),
        })
      ).json()) as { token: string; canPublish: boolean };
      assert.equal(lkStudent.canPublish, false);

      // 6. Optional Razorpay stays 503 when disabled, works when RAZORPAY_ENABLED === 'true'
      const rzpDisabledRes = await origFetch(`${baseUrl}/api/payments/razorpay/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentSetup.token}` },
        body: JSON.stringify({ amountInr: 2500 }),
      });
      assert.equal(rzpDisabledRes.status, 503);

      process.env.RAZORPAY_ENABLED = 'true';
      const rzpCreateRes = await origFetch(`${baseUrl}/api/payments/razorpay/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentSetup.token}` },
        body: JSON.stringify({ amountInr: 2500 }),
      });
      assert.equal(rzpCreateRes.status, 200);
      const rzpOrder = (await rzpCreateRes.json()) as { order: { id: string; amount: number } };
      assert.equal(rzpOrder.order.id, 'order_live_98765');

      const badPayVerify = await origFetch(`${baseUrl}/api/payments/razorpay/verify-signature`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentSetup.token}` },
        body: JSON.stringify({
          razorpay_order_id: 'order_live_98765',
          razorpay_payment_id: 'pay_test_1',
          razorpay_signature: 'forged_sig',
        }),
      });
      assert.equal(badPayVerify.status, 401);

      const goodPaySig = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update('order_live_98765|pay_test_1')
        .digest('hex');
      const goodPayVerify = await origFetch(`${baseUrl}/api/payments/razorpay/verify-signature`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentSetup.token}` },
        body: JSON.stringify({
          razorpay_order_id: 'order_live_98765',
          razorpay_payment_id: 'pay_test_1',
          razorpay_signature: goodPaySig,
        }),
      });
      assert.equal(goodPayVerify.status, 200);

      const webhookPayload = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_test_1', order_id: 'order_live_98765' } } },
      });
      const webhookSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(webhookPayload)
        .digest('hex');
      const webhookOk = await origFetch(`${baseUrl}/api/payments/razorpay/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': webhookSig },
        body: webhookPayload,
      });
      assert.equal(webhookOk.status, 200);
    } finally {
      globalThis.fetch = origFetch;
      for (const k of envKeys) {
        if (savedEnv[k] === undefined) delete process.env[k];
        else process.env[k] = savedEnv[k];
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});


