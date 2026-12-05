import { argon2id, argon2Verify } from 'hash-wasm';
import { CloudflareEnv, D1Database, IntegrationHealthServiceCheck } from './types';

export const PRIMARY_ADMIN_DIGITS = '7319785754';
export const PRIMARY_ADMIN_COUNTRY_CODE = '+91';
export const PRIMARY_ADMIN_E164 = '+917319785754';
export const BOOTSTRAP_ADMIN_EMAIL = 'educationrevolution90@gmail.com';
export const DEFAULT_FIREBASE_PROJECT_ID = 'industrious-dimension-50z9n';

export interface CountrySpec {
  code: string;
  name: string;
  minDigits: number;
  maxDigits: number;
  pattern?: RegExp;
}

export const SUPPORTED_COUNTRIES: CountrySpec[] = [
  { code: '+91', name: 'India', minDigits: 10, maxDigits: 10, pattern: /^[6-9]\d{9}$/ },
  { code: '+971', name: 'United Arab Emirates', minDigits: 9, maxDigits: 9 },
  { code: '+44', name: 'United Kingdom', minDigits: 10, maxDigits: 10 },
  { code: '+65', name: 'Singapore', minDigits: 8, maxDigits: 8 },
  { code: '+1', name: 'United States / Canada', minDigits: 10, maxDigits: 10 },
  { code: '+61', name: 'Australia', minDigits: 9, maxDigits: 9 },
  { code: '+966', name: 'Saudi Arabia', minDigits: 9, maxDigits: 9 },
  { code: '+974', name: 'Qatar', minDigits: 8, maxDigits: 8 },
  { code: '+60', name: 'Malaysia', minDigits: 9, maxDigits: 10 },
  { code: '+49', name: 'Germany', minDigits: 10, maxDigits: 12 },
];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function randomHex(bytesLen = 16): string {
  const arr = new Uint8Array(bytesLen);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomOtpCode(): string {
  const arr = new Uint32Array(1);
  // Rejection sampling prevents modulo bias across 100000..999999
  const maxUnbiased = Math.floor(0xffffffff / 900000) * 900000;
  let val = 0;
  do {
    crypto.getRandomValues(arr);
    val = arr[0];
  } while (val >= maxUnbiased);
  return String(100000 + (val % 900000));
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function strToBase64Url(str: string): string {
  return bytesToBase64Url(encoder.encode(str));
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function base64UrlToStr(input: string): string {
  return decoder.decode(base64UrlToBytes(input));
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function normalizePhoneNumber(
  rawCountryCode: string | undefined,
  rawPhone: string
): { e164: string; countryCode: string; nationalNumber: string } {
  let cc = String(rawCountryCode || '+91').trim().replace(/\s+/g, '');
  if (!cc.startsWith('+')) {
    cc = `+${cc.replace(/[^\d]/g, '')}`;
  } else {
    cc = `+${cc.slice(1).replace(/[^\d]/g, '')}`;
  }
  if (!/^\+\d{1,4}$/.test(cc)) {
    throw new Error('Invalid country code format (expected e.g. +91, +971, +44).');
  }

  let digits = String(rawPhone || '').replace(/[^\d]/g, '');
  const ccDigits = cc.slice(1);
  const spec = SUPPORTED_COUNTRIES.find((c) => c.code === cc);
  const shouldStripPrefix = spec
    ? digits.length > spec.maxDigits && digits.startsWith(ccDigits)
    : digits.length > 10 && digits.startsWith(ccDigits) && digits.length - ccDigits.length >= 7;
  if (shouldStripPrefix) {
    digits = digits.slice(ccDigits.length);
  }
  if (digits.startsWith('0') && (spec ? digits.length > spec.maxDigits : digits.length > 8)) {
    digits = digits.replace(/^0+/, '');
  }
  if (spec) {
    if (digits.length < spec.minDigits || digits.length > spec.maxDigits) {
      throw new Error(
        `${spec.name} (${cc}) mobile numbers must contain ${
          spec.minDigits === spec.maxDigits ? spec.minDigits : `${spec.minDigits}–${spec.maxDigits}`
        } digits.`
      );
    }
    if (spec.pattern && !spec.pattern.test(digits)) {
      throw new Error(`Enter a valid ${spec.name} (${cc}) mobile number.`);
    }
  } else if (digits.length < 7 || digits.length > 14) {
    throw new Error('International mobile numbers must be 7 to 14 digits excluding country code.');
  }

  const e164 = `${cc}${digits}`;
  if (e164.length < 9 || e164.length > 16) {
    throw new Error('Normalized phone number must be valid E.164 format.');
  }

  return { e164, countryCode: cc, nationalNumber: digits };
}

export function validatePasswordStrength(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'Password must not exceed 128 characters.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one lowercase letter.' };
  }
  if (!/\d/.test(password)) {
    return { valid: false, message: 'Password must contain at least one number.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one special character (e.g., !@#$%).' };
  }
  return { valid: true };
}

export type SecurityRole = 'admin' | 'branch_manager' | 'teacher' | 'student' | 'international_student';

const DEFAULT_PERMISSIONS_BY_ROLE: Record<SecurityRole, string[]> = {
  admin: ['*'],
  branch_manager: [
    'view_branch_students',
    'manage_enquiries',
    'manage_admissions',
    'create_students',
    'manage_batches',
    'manage_fees',
    'mark_attendance',
    'publish_announcements',
    'manage_materials',
    'manage_timetable',
    'view_branch_analytics',
    'change_own_password',
  ],
  teacher: [
    'view_assigned_students',
    'mark_attendance',
    'publish_announcements',
    'manage_materials',
    'host_live_class',
    'generate_questions',
    'change_own_password',
  ],
  student: ['view_self_profile', 'view_learning_portal', 'take_exams', 'change_own_password'],
  international_student: ['view_self_profile', 'view_learning_portal', 'take_exams', 'change_own_password'],
};

export function getDefaultPermissionsForRole(role: SecurityRole): string[] {
  return [...(DEFAULT_PERMISSIONS_BY_ROLE[role] || DEFAULT_PERMISSIONS_BY_ROLE.student)];
}

export function parsePermissions(permissionsJson: string | null | undefined, role: SecurityRole): string[] {
  if (role === 'admin') return ['*'];
  if (!permissionsJson) return getDefaultPermissionsForRole(role);
  try {
    const parsed = JSON.parse(permissionsJson) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed.map((p) => String(p).trim()).filter(Boolean);
      if (cleaned.length > 0) return cleaned.filter((p) => p !== '*');
    }
  } catch {
    // fallback to role defaults
  }
  return getDefaultPermissionsForRole(role);
}

export function computeLockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  if (failedAttempts === 5) return 30 * 1000;
  if (failedAttempts === 6) return 60 * 1000;
  if (failedAttempts === 7) return 5 * 60 * 1000;
  return 15 * 60 * 1000;
}

export function generateResetToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function generateCsrfToken(): string {
  return randomHex(24);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function needsPasswordRehash(hash: string | null | undefined): boolean {
  return !hash || !hash.startsWith('$argon2id$');
}

export async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return argon2id({
    password,
    salt,
    parallelism: 1,
    iterations: 2,
    memorySize: 19456,
    hashLength: 32,
    outputType: 'encoded',
  });
}

export async function hashPasswordPbkdf2(password: string): Promise<string> {
  const iterations = 100000;
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `$pbkdf2-sha256$${iterations}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;
  if (storedHash.startsWith('$argon2id$')) {
    try {
      return await argon2Verify({ password, hash: storedHash });
    } catch {
      return false;
    }
  }
  if (!storedHash.startsWith('$pbkdf2-sha256$')) {
    return false;
  }
  const parts = storedHash.split('$');
  // ["", "pbkdf2-sha256", "100000", saltB64, hashB64]
  if (parts.length !== 5) return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 100000) {
    return false;
  }
  const saltBytes = base64UrlToBytes(parts[3]);
  const saltBuf = new Uint8Array(saltBytes.length);
  saltBuf.set(saltBytes);
  const expectedB64 = parts[4];
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBuf, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const computedB64 = bytesToBase64Url(new Uint8Array(derived));
  return timingSafeEqualStr(computedB64, expectedB64);
}

export function getConfiguredSessionSecret(env: CloudflareEnv): string | null {
  const configured = env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : null;
}

export function requireSessionSecret(env: CloudflareEnv): string {
  const secret = getConfiguredSessionSecret(env);
  if (!secret) {
    throw new Error(
      'SESSION_SECRET is not configured in Cloudflare Pages environment secrets (minimum 16 characters required).'
    );
  }
  return secret;
}

export async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(sig);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const bytes = await hmacSha256Bytes(secret, message);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface SessionTokenPayload {
  uid: string;
  role: SecurityRole;
  branchId: 'sobhan' | 'allalpatti' | 'online-global';
  branchScope: 'all' | 'sobhan' | 'allalpatti' | 'online-global' | 'none';
  tokenVersion: number;
  iat: number;
  exp: number;
}

export async function signSessionToken(
  env: CloudflareEnv,
  claims: Omit<SessionTokenPayload, 'iat' | 'exp'>,
  ttlSeconds?: number
): Promise<string> {
  const secret = requireSessionSecret(env);
  const nowSec = Math.floor(Date.now() / 1000);
  const envHours = Number(env.SESSION_TTL_HOURS || 24);
  const resolvedTtl = ttlSeconds ?? Math.max(1, Math.min(168, envHours)) * 3600;
  const payload: SessionTokenPayload = {
    ...claims,
    iat: nowSec,
    exp: nowSec + resolvedTtl,
  };
  const headerB64 = strToBase64Url(JSON.stringify({ alg: 'HS256', typ: 'ERI-SESSION' }));
  const payloadB64 = strToBase64Url(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sigBytes = await hmacSha256Bytes(secret, data);
  return `${data}.${bytesToBase64Url(sigBytes)}`;
}

export async function verifySessionToken(env: CloudflareEnv, token: string): Promise<SessionTokenPayload | null> {
  try {
    const secret = getConfiguredSessionSecret(env);
    if (!secret) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = bytesToBase64Url(await hmacSha256Bytes(secret, data));
    if (!timingSafeEqualStr(expectedSig, sigB64)) return null;
    const payload = JSON.parse(base64UrlToStr(payloadB64)) as SessionTokenPayload;
    if (!payload.uid || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function hashOtpCode(env: CloudflareEnv, challengeId: string, otp: string): Promise<string> {
  const secret = requireSessionSecret(env);
  return hmacSha256Hex(secret, `${challengeId}:${otp.trim()}`);
}

export async function verifyOtpHash(
  env: CloudflareEnv,
  challengeId: string,
  otp: string,
  storedHash: string
): Promise<boolean> {
  const secret = getConfiguredSessionSecret(env);
  if (!secret) return false;
  const computed = await hmacSha256Hex(secret, `${challengeId}:${otp.trim()}`);
  return timingSafeEqualStr(computed, storedHash);
}

export async function verifyRazorpayHmacHex(payload: string, signature: string, secret: string): Promise<boolean> {
  if (!payload || !signature || !secret) return false;
  const expectedHex = await hmacSha256Hex(secret, payload);
  return timingSafeEqualStr(expectedHex, signature.trim().toLowerCase());
}

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  email_verified?: boolean;
  phone_number?: string;
  name?: string;
  firebase?: { sign_in_provider?: string };
}

interface JwkCacheEntry {
  keys: Array<JsonWebKey & { kid?: string; alg?: string; use?: string }>;
  expiresAt: number;
}

let cachedFirebaseJwks: JwkCacheEntry | null = null;

async function fetchFirebaseJwks(forceRefresh = false): Promise<JwkCacheEntry['keys']> {
  const now = Date.now();
  if (!forceRefresh && cachedFirebaseJwks && cachedFirebaseJwks.expiresAt > now) {
    return cachedFirebaseJwks.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public JWK keys (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  cachedFirebaseJwks = {
    keys,
    expiresAt: now + 5 * 60 * 1000,
  };
  return keys;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string
): Promise<VerifiedFirebaseToken> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToStr(headerB64)) as { alg?: string; kid?: string };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid Firebase token header.');
  }

  const payload = JSON.parse(base64UrlToStr(payloadB64)) as VerifiedFirebaseToken & {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Firebase token missing subject.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase token has expired.');
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error('Firebase token issued in the future.');
  }

  let keys = await fetchFirebaseJwks(false);
  let matching = keys.find((k) => k.kid === header.kid);
  if (!matching) {
    keys = await fetchFirebaseJwks(true);
    matching = keys.find((k) => k.kid === header.kid);
  }
  if (!matching) {
    throw new Error('Unable to match Firebase signing key.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matching,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sigBytes = base64UrlToBytes(sigB64);
  const sigBuf = new Uint8Array(sigBytes.length);
  sigBuf.set(sigBytes);
  const dataBytes = encoder.encode(`${headerB64}.${payloadB64}`);
  const verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBuf, dataBytes);
  if (!verified) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    email_verified: payload.email_verified,
    phone_number: payload.phone_number,
    name: payload.name,
    firebase: payload.firebase,
  };
}

export function getSmsProviderStatus(env: CloudflareEnv): {
  configured: boolean;
  provider: 'twilio' | 'msg91' | 'none';
  internationalSupported: boolean;
  allowedCountries: string[];
  twilioEnabled: boolean;
  twilioCredentialsPresent: boolean;
  msg91Enabled: boolean;
  msg91CredentialsPresent: boolean;
} {
  const twilioEnabled = env.TWILIO_ENABLED === 'true';
  const twilioSid = env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = env.TWILIO_FROM_NUMBER?.trim();
  const twilioCredentialsPresent = Boolean(twilioSid && twilioToken && twilioFrom);

  const msg91Enabled = env.MSG91_ENABLED === 'true';
  const msg91Key = env.MSG91_AUTH_KEY?.trim();
  const msg91Tpl = env.MSG91_TEMPLATE_ID?.trim();
  const msg91CredentialsPresent = Boolean(msg91Key && msg91Tpl);

  if (twilioEnabled && twilioCredentialsPresent) {
    const allowedRaw = env.TWILIO_ALLOWED_COUNTRIES?.trim() || '+91';
    const allowedCountries = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const internationalSupported =
      env.TWILIO_INTERNATIONAL_ENABLED === 'true' || allowedCountries.some((c) => c !== '+91');
    return {
      configured: true,
      provider: 'twilio',
      internationalSupported,
      allowedCountries,
      twilioEnabled,
      twilioCredentialsPresent,
      msg91Enabled,
      msg91CredentialsPresent,
    };
  }

  if (msg91Enabled && msg91CredentialsPresent) {
    return {
      configured: true,
      provider: 'msg91',
      internationalSupported: false,
      allowedCountries: ['+91'],
      twilioEnabled,
      twilioCredentialsPresent,
      msg91Enabled,
      msg91CredentialsPresent,
    };
  }

  return {
    configured: false,
    provider: 'none',
    internationalSupported: false,
    allowedCountries: [],
    twilioEnabled,
    twilioCredentialsPresent,
    msg91Enabled,
    msg91CredentialsPresent,
  };
}

export async function dispatchSmsOtp(
  env: CloudflareEnv,
  e164Phone: string,
  countryCode: string,
  otpCode: string
): Promise<{ sent: boolean; provider: string; messageId?: string }> {
  const status = getSmsProviderStatus(env);
  if (!status.configured) {
    throw new Error(
      'Server SMS OTP providers (Twilio and MSG91) are disabled by default or not configured. Enable TWILIO_ENABLED="true" or MSG91_ENABLED="true" with credentials, or use Firebase Phone Authentication.'
    );
  }
  if (
    countryCode !== '+91' &&
    (!status.internationalSupported ||
      (!status.allowedCountries.includes('*') && !status.allowedCountries.includes(countryCode)))
  ) {
    throw new Error(
      `International SMS OTP to ${countryCode} is not enabled on the current provider configuration.`
    );
  }

  if (status.provider === 'twilio') {
    const sid = env.TWILIO_ACCOUNT_SID!.trim();
    const token = env.TWILIO_AUTH_TOKEN!.trim();
    const from = env.TWILIO_FROM_NUMBER!.trim();
    const auth = btoa(`${sid}:${token}`);
    const body = new URLSearchParams({
      To: e164Phone,
      From: from,
      Body: `Your Education Revolution Institute (ERI) verification code is ${otpCode}. Valid for 5 minutes. Do not share this code.`,
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok || !json.sid) {
      throw new Error(`Twilio SMS dispatch failed (${res.status}): ${json.message || 'Provider rejected request'}`);
    }
    return { sent: true, provider: 'twilio', messageId: json.sid };
  }

  const authKey = env.MSG91_AUTH_KEY!.trim();
  const templateId = env.MSG91_TEMPLATE_ID!.trim();
  const mobileNoPlus = e164Phone.replace(/^\+/, '');
  const res = await fetch('https://control.msg91.com/api/v5/otp', {
    method: 'POST',
    headers: {
      authkey: authKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      template_id: templateId,
      mobile: mobileNoPlus,
      otp: otpCode,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { type?: string; request_id?: string; message?: string };
  if (!res.ok || json.type === 'error') {
    throw new Error(`MSG91 OTP dispatch failed (${res.status}): ${json.message || 'Provider rejected request'}`);
  }
  return { sent: true, provider: 'msg91', messageId: json.request_id };
}

export function isEmailNotificationConfigured(env: CloudflareEnv): boolean {
  return Boolean(
    env.RESEND_API_KEY?.trim() && env.NOTIFY_FROM_EMAIL?.trim() && env.ADMIN_ALERT_EMAIL?.trim()
  );
}

export async function sendResendEmail(
  env: CloudflareEnv,
  params: { to: string[]; subject: string; text: string }
): Promise<{ status: 'sent' | 'failed' | 'not_configured'; id?: string; error?: string }> {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.NOTIFY_FROM_EMAIL?.trim();
  if (!apiKey || !from || params.to.length === 0) {
    return { status: 'not_configured', error: 'RESEND_API_KEY, NOTIFY_FROM_EMAIL, or recipient email is unset.' };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: params.to,
        subject: params.subject,
        text: params.text,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: { message?: string } };
    if (!res.ok || !json.id) {
      return {
        status: 'failed',
        error: json.message || json.error?.message || `Resend returned HTTP ${res.status}`,
      };
    }
    return { status: 'sent', id: json.id };
  } catch (err) {
    return { status: 'failed', error: err instanceof Error ? err.message : 'Resend network error' };
  }
}

export async function sendAdminAlertEmail(
  env: CloudflareEnv,
  params: { subject: string; text: string }
): Promise<'sent' | 'failed' | 'not_configured'> {
  if (!isEmailNotificationConfigured(env)) {
    return 'not_configured';
  }
  const result = await sendResendEmail(env, {
    to: [env.ADMIN_ALERT_EMAIL!.trim()],
    subject: params.subject,
    text: params.text,
  });
  return result.status;
}

export async function mintLiveKitToken(
  env: CloudflareEnv,
  params: {
    roomName: string;
    identity: string;
    displayName: string;
    canPublish: boolean;
    roomAdmin: boolean;
    ttlSeconds?: number;
  }
): Promise<{ token: string; url: string; roomName: string; identity: string; canPublish: boolean }> {
  const url = env.LIVEKIT_URL?.trim();
  const apiKey = env.LIVEKIT_API_KEY?.trim();
  const apiSecret = env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) {
    throw new Error('LiveKit WebRTC credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are not configured.');
  }
  if (!/^wss?:\/\/|^https?:\/\//i.test(url)) {
    throw new Error('LIVEKIT_URL must start with wss:// or https://.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(300, Math.min(28800, params.ttlSeconds ?? 7200));
  const payload = {
    exp: nowSec + ttl,
    nbf: Math.max(0, nowSec - 5),
    iss: apiKey,
    sub: params.identity,
    name: params.displayName,
    video: {
      roomJoin: true,
      room: params.roomName,
      canPublish: params.canPublish,
      canSubscribe: true,
      canPublishData: true,
      roomAdmin: params.roomAdmin,
    },
  };
  const headerB64 = strToBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = strToBase64Url(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sigBytes = await hmacSha256Bytes(apiSecret, data);
  return {
    token: `${data}.${bytesToBase64Url(sigBytes)}`,
    url,
    roomName: params.roomName,
    identity: params.identity,
    canPublish: params.canPublish,
  };
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return '';
  if (phone.length <= 6) return '***';
  return `${phone.slice(0, 3)}******${phone.slice(-4)}`;
}

// Per-isolate fallback limiter when D1 isn't bound
const memoryRateBuckets = new Map<string, number[]>();

export async function checkEdgeRateLimit(
  db: D1Database | undefined,
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (!db) {
    const existing = (memoryRateBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (existing.length >= maxRequests) {
      const oldest = existing[0] ?? now;
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
    }
    existing.push(now);
    memoryRateBuckets.set(key, existing);
    return { allowed: true, retryAfterSec: 0 };
  }

  try {
    const row = await db
      .prepare('SELECT hits_json FROM rate_limits WHERE bucket_key = ?')
      .bind(key)
      .first<{ hits_json: string }>();
    const existing = (row ? (JSON.parse(row.hits_json || '[]') as number[]) : []).filter((ts) => ts > cutoff);
    if (existing.length >= maxRequests) {
      const oldest = existing[0] ?? now;
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
    }
    existing.push(now);
    await db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, hits_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET hits_json = excluded.hits_json, updated_at = excluded.updated_at`
      )
      .bind(key, JSON.stringify(existing), now)
      .run();
    return { allowed: true, retryAfterSec: 0 };
  } catch {
    // Fail open to memory bucket if rate_limits table not migrated yet
    const existing = (memoryRateBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (existing.length >= maxRequests) {
      const oldest = existing[0] ?? now;
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
    }
    existing.push(now);
    memoryRateBuckets.set(key, existing);
    return { allowed: true, retryAfterSec: 0 };
  }
}

export async function runLiveIntegrationsHealthCheck(
  env: CloudflareEnv,
  options: { probeLive: boolean; checkDatabase: () => Promise<{ ok: boolean; detail: string; latencyMs: number }> }
): Promise<{
  overall: 'healthy' | 'degraded';
  runtime: 'cloudflare-pages-functions' | 'node-express';
  checkedAt: string;
  services: IntegrationHealthServiceCheck[];
}> {
  const checkedAt = new Date().toISOString();
  const sms = getSmsProviderStatus(env);
  const firebaseProjectId = env.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;
  const sessionSecretConfigured = Boolean(getConfiguredSessionSecret(env));
  const resendHasKey = Boolean(env.RESEND_API_KEY?.trim());
  const resendComplete = isEmailNotificationConfigured(env);
  const waToken = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const waPhoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const waConfigured = Boolean(waToken && waPhoneId);
  const lkUrl = env.LIVEKIT_URL?.trim();
  const lkKey = env.LIVEKIT_API_KEY?.trim();
  const lkSecret = env.LIVEKIT_API_SECRET?.trim();
  const lkConfigured = Boolean(lkUrl && lkKey && lkSecret);
  const rzpEnabled = env.RAZORPAY_ENABLED === 'true';
  const rzpKeyId = env.RAZORPAY_KEY_ID?.trim();
  const rzpKeySecret = env.RAZORPAY_KEY_SECRET?.trim();
  const rzpConfigured = Boolean(rzpEnabled && rzpKeyId && rzpKeySecret);
  const geminiConfigured = Boolean(env.GEMINI_API_KEY?.trim());

  const services: IntegrationHealthServiceCheck[] = [];

  // 1. Database check
  const dbCheck = await options.checkDatabase();
  services.push({
    id: 'database',
    name: 'Persistent Database (D1 / SQLite)',
    required: true,
    enabled: true,
    configured: dbCheck.ok,
    operational: dbCheck.ok ? 'operational' : 'degraded',
    checkedAt,
    summary: dbCheck.ok ? 'Connected & schema ready' : 'Database unavailable',
    detail: dbCheck.detail,
    latencyMs: dbCheck.latencyMs,
  });

  // 2. Session Signing Secret
  services.push({
    id: 'session',
    name: 'Session Signing (HMAC-SHA256)',
    required: true,
    enabled: true,
    configured: sessionSecretConfigured,
    operational: sessionSecretConfigured ? 'operational' : 'degraded',
    checkedAt,
    summary: sessionSecretConfigured
      ? 'SESSION_SECRET configured (>=16 chars)'
      : 'SESSION_SECRET missing in environment secrets',
    detail: sessionSecretConfigured
      ? 'HttpOnly SameSite=None cookies & Bearer tokens active.'
      : 'Set SESSION_SECRET (32+ random chars) in Cloudflare Pages environment secrets.',
  });

  // 3. Firebase Auth JWKS
  let fbCheck: IntegrationHealthServiceCheck = {
    id: 'firebaseAuth',
    name: 'Firebase Auth Verification',
    required: true,
    enabled: true,
    configured: Boolean(firebaseProjectId),
    operational: 'operational',
    checkedAt,
    summary: `Project ${firebaseProjectId} configured`,
  };
  if (options.probeLive) {
    const t0 = Date.now();
    try {
      const keys = await fetchFirebaseJwks(true);
      fbCheck = {
        ...fbCheck,
        operational: keys.length > 0 ? 'operational' : 'degraded',
        summary: keys.length > 0 ? `JWKS reachable (${keys.length} signing keys)` : 'No public JWKs returned',
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      fbCheck = {
        ...fbCheck,
        operational: 'degraded',
        summary: 'JWKS probe failed',
        detail: err instanceof Error ? err.message : 'Unable to reach Google JWK endpoint.',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(fbCheck);

  // 4. Resend Email
  let resendCheck: IntegrationHealthServiceCheck = {
    id: 'resend',
    name: 'Resend Email Alerts',
    required: false,
    enabled: resendHasKey,
    configured: resendComplete,
    operational: resendComplete ? 'operational' : resendHasKey ? 'degraded' : 'unconfigured',
    checkedAt,
    summary: resendComplete
      ? 'API key, sender & admin alert recipient configured'
      : resendHasKey
      ? 'RESEND_API_KEY present, sender or admin recipient missing'
      : 'Resend secrets not set',
  };
  if (options.probeLive && resendHasKey) {
    const t0 = Date.now();
    try {
      const res = await fetch('https://api.resend.com/domains', {
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}` },
      });
      const json = (await res.json().catch(() => ({}))) as { data?: Array<{ name?: string; status?: string }>; message?: string };
      const latencyMs = Date.now() - t0;
      if (res.ok && resendComplete) {
        const verifiedCount = (json.data || []).filter((d) => d.status === 'verified').length;
        resendCheck = {
          ...resendCheck,
          operational: 'operational',
          summary: `API authenticated (${verifiedCount} verified domain(s))`,
          latencyMs,
        };
      } else {
        resendCheck = {
          ...resendCheck,
          operational: 'degraded',
          summary: `API check returned HTTP ${res.status}`,
          detail: json.message || (!resendComplete ? 'NOTIFY_FROM_EMAIL or ADMIN_ALERT_EMAIL missing.' : undefined),
          latencyMs,
        };
      }
    } catch (err) {
      resendCheck = {
        ...resendCheck,
        operational: 'degraded',
        summary: 'Resend probe unreachable',
        detail: err instanceof Error ? err.message : 'Network error',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(resendCheck);

  // 5. Meta WhatsApp Cloud API
  let waCheck: IntegrationHealthServiceCheck = {
    id: 'whatsapp',
    name: 'Meta WhatsApp Cloud API',
    required: false,
    enabled: waConfigured,
    configured: waConfigured,
    operational: waConfigured ? 'operational' : 'unconfigured',
    checkedAt,
    summary: waConfigured ? 'Access token & Phone Number ID configured' : 'WhatsApp secrets not set',
  };
  if (options.probeLive && waConfigured) {
    const t0 = Date.now();
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneId!)}?fields=id,verified_name,display_phone_number`,
        { headers: { Authorization: `Bearer ${waToken}` } }
      );
      const json = (await res.json().catch(() => ({}))) as {
        id?: string;
        verified_name?: string;
        error?: { message?: string };
      };
      const latencyMs = Date.now() - t0;
      if (res.ok && json.id) {
        waCheck = {
          ...waCheck,
          operational: 'operational',
          summary: `Graph API verified (${json.verified_name || 'Connected'})`,
          latencyMs,
        };
      } else {
        waCheck = {
          ...waCheck,
          operational: 'degraded',
          summary: `Graph API returned HTTP ${res.status}`,
          detail: json.error?.message || 'Token or Phone Number ID rejected by Meta Graph API.',
          latencyMs,
        };
      }
    } catch (err) {
      waCheck = {
        ...waCheck,
        operational: 'degraded',
        summary: 'Meta Graph probe unreachable',
        detail: err instanceof Error ? err.message : 'Network error',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(waCheck);

  // 6. LiveKit WebRTC
  let lkCheck: IntegrationHealthServiceCheck = {
    id: 'livekit',
    name: 'LiveKit WebRTC Classroom',
    required: false,
    enabled: lkConfigured,
    configured: lkConfigured,
    operational: lkConfigured ? 'operational' : 'unconfigured',
    checkedAt,
    summary: lkConfigured ? 'Room URL, API Key & Secret configured for HS256 token minting' : 'LiveKit credentials not set',
  };
  if (options.probeLive && lkConfigured) {
    const t0 = Date.now();
    try {
      const httpProbeUrl = lkUrl!.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
      const res = await fetch(httpProbeUrl, { method: 'HEAD' });
      const latencyMs = Date.now() - t0;
      lkCheck = {
        ...lkCheck,
        operational: res.status < 500 ? 'operational' : 'degraded',
        summary: `Host reachable (HTTP ${res.status}) & JWT signing ready`,
        latencyMs,
      };
    } catch (err) {
      lkCheck = {
        ...lkCheck,
        operational: 'degraded',
        summary: 'LiveKit host unreachable',
        detail: err instanceof Error ? err.message : 'Unable to reach LIVEKIT_URL host.',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(lkCheck);

  // 7. Razorpay (Optional, disabled by default)
  let rzpCheck: IntegrationHealthServiceCheck = {
    id: 'razorpay',
    name: 'Razorpay Payments (Optional)',
    required: false,
    enabled: rzpEnabled,
    configured: rzpConfigured,
    operational: !rzpEnabled ? 'disabled' : rzpConfigured ? 'operational' : 'degraded',
    checkedAt,
    summary: !rzpEnabled
      ? 'Disabled by default (RAZORPAY_ENABLED != true)'
      : rzpConfigured
      ? 'Enabled & API keys configured'
      : 'RAZORPAY_ENABLED=true but RAZORPAY_KEY_ID / SECRET missing',
  };
  if (options.probeLive && rzpEnabled && rzpConfigured) {
    const t0 = Date.now();
    try {
      const auth = btoa(`${rzpKeyId}:${rzpKeySecret}`);
      const res = await fetch('https://api.razorpay.com/v1/orders?count=1', {
        headers: { Authorization: `Basic ${auth}` },
      });
      const latencyMs = Date.now() - t0;
      rzpCheck = {
        ...rzpCheck,
        operational: res.ok ? 'operational' : 'degraded',
        summary: res.ok ? 'Razorpay REST API authenticated' : `Razorpay API returned HTTP ${res.status}`,
        latencyMs,
      };
    } catch (err) {
      rzpCheck = {
        ...rzpCheck,
        operational: 'degraded',
        summary: 'Razorpay probe unreachable',
        detail: err instanceof Error ? err.message : 'Network error',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(rzpCheck);

  // 8. Gemini AI
  let geminiCheck: IntegrationHealthServiceCheck = {
    id: 'gemini',
    name: 'Gemini AI Assessment Engine',
    required: false,
    enabled: geminiConfigured,
    configured: geminiConfigured,
    operational: geminiConfigured ? 'operational' : 'unconfigured',
    checkedAt,
    summary: geminiConfigured ? 'GEMINI_API_KEY configured' : 'GEMINI_API_KEY not set',
  };
  if (options.probeLive && geminiConfigured) {
    const t0 = Date.now();
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(
          env.GEMINI_API_KEY!.trim()
        )}`
      );
      const latencyMs = Date.now() - t0;
      geminiCheck = {
        ...geminiCheck,
        operational: res.ok ? 'operational' : 'degraded',
        summary: res.ok ? 'Gemini API reachable & key valid' : `Gemini API returned HTTP ${res.status}`,
        latencyMs,
      };
    } catch (err) {
      geminiCheck = {
        ...geminiCheck,
        operational: 'degraded',
        summary: 'Gemini probe unreachable',
        detail: err instanceof Error ? err.message : 'Network error',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(geminiCheck);

  // 9. Twilio (Optional, disabled by default)
  let twilioCheck: IntegrationHealthServiceCheck = {
    id: 'twilio',
    name: 'Twilio SMS OTP (Optional)',
    required: false,
    enabled: sms.twilioEnabled,
    configured: sms.twilioEnabled && sms.twilioCredentialsPresent,
    operational: !sms.twilioEnabled
      ? 'disabled'
      : sms.twilioCredentialsPresent
      ? 'operational'
      : 'degraded',
    checkedAt,
    summary: !sms.twilioEnabled
      ? 'Disabled by default (TWILIO_ENABLED != true)'
      : sms.twilioCredentialsPresent
      ? 'Enabled & credentials configured'
      : 'TWILIO_ENABLED=true but credentials missing',
  };
  if (options.probeLive && sms.twilioEnabled && sms.twilioCredentialsPresent) {
    const t0 = Date.now();
    try {
      const sid = env.TWILIO_ACCOUNT_SID!.trim();
      const auth = btoa(`${sid}:${env.TWILIO_AUTH_TOKEN!.trim()}`);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, {
        headers: { Authorization: `Basic ${auth}` },
      });
      const latencyMs = Date.now() - t0;
      twilioCheck = {
        ...twilioCheck,
        operational: res.ok ? 'operational' : 'degraded',
        summary: res.ok ? 'Twilio account API authenticated' : `Twilio returned HTTP ${res.status}`,
        latencyMs,
      };
    } catch (err) {
      twilioCheck = {
        ...twilioCheck,
        operational: 'degraded',
        summary: 'Twilio probe unreachable',
        detail: err instanceof Error ? err.message : 'Network error',
        latencyMs: Date.now() - t0,
      };
    }
  }
  services.push(twilioCheck);

  // 10. MSG91 (Optional, disabled by default)
  services.push({
    id: 'msg91',
    name: 'MSG91 SMS OTP (Optional)',
    required: false,
    enabled: sms.msg91Enabled,
    configured: sms.msg91Enabled && sms.msg91CredentialsPresent,
    operational: !sms.msg91Enabled
      ? 'disabled'
      : sms.msg91CredentialsPresent
      ? 'operational'
      : 'degraded',
    checkedAt,
    summary: !sms.msg91Enabled
      ? 'Disabled by default (MSG91_ENABLED != true)'
      : sms.msg91CredentialsPresent
      ? 'Enabled & template credentials configured'
      : 'MSG91_ENABLED=true but MSG91_AUTH_KEY / TEMPLATE_ID missing',
  });

  const hasCriticalDegradation = services.some((s) => s.required && s.operational !== 'operational');
  const hasEnabledDegradation = services.some((s) => s.enabled && s.operational === 'degraded');

  return {
    overall: hasCriticalDegradation || hasEnabledDegradation ? 'degraded' : 'healthy',
    runtime: 'cloudflare-pages-functions',
    checkedAt,
    services,
  };
}
