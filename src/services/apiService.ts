import { auth } from './firebase';
import {
  AdminNotificationCounts,
  AdminNotificationItem,
  AdmissionApplicationItem,
  AdmissionStatus,
  AuditLogItem,
  AuthCapabilities,
  BranchId,
  IntegrationHealthReport,
  IntegrationStatus,
  LiveKitTokenResponse,
  PasswordResetRequestItem,
  PublicSiteData,
  QuestionBankItem,
  SampleTestSubmitResponse,
  SiteAnnouncementItem,
  SiteBranchItem,
  SiteContactConfig,
  SiteCourseItem,
  SitePosterItem,
  SiteTeacherItem,
  SiteVideoItem,
  TeacherAccountSummary,
  TeacherStudentRosterItem,
  UserAccountProfile,
} from '../types';

// Stored strictly in JS memory for active SPA session; cross-reload persistence uses HttpOnly cookie.
let inMemorySessionToken: string | null = null;
let inMemoryCsrfToken: string | null = null;

export function setApiSessionToken(token: string | null) {
  inMemorySessionToken = token;
}

export function getApiSessionToken(): string | null {
  return inMemorySessionToken;
}

function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookieValue('eri_csrf') || inMemoryCsrfToken;
  if (existing) {
    inMemoryCsrfToken = existing;
    return existing;
  }
  try {
    const res = await fetch('/api/auth/csrf', { credentials: 'include' });
    if (!res.ok) return null;
    const data = (await res.json()) as { csrfToken?: string };
    if (data.csrfToken) {
      inMemoryCsrfToken = data.csrfToken;
      return data.csrfToken;
    }
  } catch {
    // ignore offline errors
  }
  return readCookieValue('eri_csrf');
}

async function getAuthHeaders(required = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
    return headers;
  }
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
    return headers;
  }
  if (required) {
    // Allow HttpOnly cookie to ride along via credentials: 'include' when session was restored via cookie
    return headers;
  }
  return headers;
}

async function apiJson<T>(url: string, init?: RequestInit & { authRequired?: boolean }): Promise<T> {
  const { authRequired = false, headers: customHeaders, ...rest } = init || {};
  const method = String(rest.method || 'GET').toUpperCase();
  const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  const baseHeaders = await getAuthHeaders(authRequired);
  if (isMutation) {
    let csrf = readCookieValue('eri_csrf') || inMemoryCsrfToken;
    if (!csrf && authRequired) {
      csrf = await ensureCsrfToken();
    }
    if (csrf) {
      baseHeaders['X-CSRF-Token'] = csrf;
    }
  }

  const res = await fetch(url, {
    credentials: 'include',
    ...rest,
    headers: {
      ...baseHeaders,
      ...(customHeaders || {}),
    },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text || 'Unexpected server response.' };
  }
  if (!res.ok) {
    const err = new Error(String(data.error || data.details || `Request failed (${res.status})`));
    (err as Error & { status?: number; payload?: unknown }).status = res.status;
    (err as Error & { status?: number; payload?: unknown }).payload = data;
    throw err;
  }
  if (typeof data.csrfToken === 'string' && data.csrfToken) {
    inMemoryCsrfToken = data.csrfToken;
  }
  return data as T;
}

// ============================================================================
// CAPABILITIES, SESSION & INTEGRATIONS
// ============================================================================

export async function fetchAuthCapabilities(): Promise<AuthCapabilities> {
  return apiJson<AuthCapabilities>('/api/auth/capabilities');
}

export async function fetchServerSession(): Promise<{ authenticated: boolean; user?: UserAccountProfile }> {
  const res = await fetch('/api/auth/session', {
    credentials: 'include',
    headers: await getAuthHeaders(false),
  });
  if (!res.ok) return { authenticated: false };
  return (await res.json()) as { authenticated: boolean; user?: UserAccountProfile };
}

export async function logoutServerSession(revokeAll = false): Promise<void> {
  try {
    await apiJson('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ revokeAll }),
    });
  } finally {
    inMemorySessionToken = null;
    inMemoryCsrfToken = null;
  }
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus> {
  return apiJson<IntegrationStatus>('/api/integrations/status', { authRequired: true });
}

export async function fetchAdminIntegrationHealth(live = false): Promise<IntegrationHealthReport> {
  const q = live ? '?live=true' : '';
  return apiJson<IntegrationHealthReport>(`/api/admin/integrations/health${q}`, { authRequired: true });
}

export async function probeAdminIntegrationHealth(): Promise<IntegrationHealthReport> {
  return apiJson<IntegrationHealthReport>('/api/admin/integrations/health/probe', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify({}),
  });
}

export async function sendAdminTestEmail(): Promise<{ sent: boolean; messageId?: string; error?: string }> {
  return apiJson('/api/admin/email/test', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify({}),
  });
}

export async function fetchLiveKitToken(roomName = 'eri-live-classroom'): Promise<LiveKitTokenResponse> {
  return apiJson<LiveKitTokenResponse>('/api/livekit/token', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify({ roomName }),
  });
}

// ============================================================================
// MODULE 1: ADMIN AUTHENTICATION (+91 7319785754 SUPER ADMIN)
// ============================================================================

export async function fetchAdminStatus(): Promise<{
  initialized: boolean;
  countryCode: string;
  maskedMobile: string;
}> {
  return apiJson('/api/auth/admin/status');
}

export async function setupSuperAdmin(params: {
  phoneNumber: string;
  countryCode: string;
  fullName: string;
  password: string;
  confirmPassword: string;
}): Promise<{ token: string; csrfToken?: string; user: UserAccountProfile }> {
  const res = await apiJson<{ token: string; csrfToken?: string; user: UserAccountProfile }>('/api/auth/admin/setup', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

export async function loginAdminWithMobile(params: {
  phoneNumber: string;
  countryCode: string;
  password: string;
}): Promise<{ token: string; csrfToken?: string; user: UserAccountProfile }> {
  const res = await apiJson<{ token: string; csrfToken?: string; user: UserAccountProfile }>('/api/auth/admin/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

// ============================================================================
// MODULE 2 & 3: TEACHER, INDIAN & INTERNATIONAL STUDENT AUTH (NO OTP)
// ============================================================================

export async function loginTeacherWithPassword(params: {
  identifier: string;
  countryCode?: string;
  password: string;
}): Promise<{ token: string; csrfToken?: string; user: UserAccountProfile }> {
  const res = await apiJson<{ token: string; csrfToken?: string; user: UserAccountProfile }>('/api/auth/teacher/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

export async function registerIndianStudent(params: {
  fullName: string;
  phoneNumber: string;
  countryCode: string;
  email?: string;
  guardianName: string;
  classId: string;
  subject: string;
  branchId: BranchId;
  academicSession: string;
  password: string;
  confirmPassword: string;
}): Promise<{ token: string; csrfToken?: string; studentId: string; applicationId: string; user: UserAccountProfile }> {
  const res = await apiJson<{
    token: string;
    csrfToken?: string;
    studentId: string;
    applicationId: string;
    user: UserAccountProfile;
  }>('/api/auth/student/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

export async function loginIndianStudent(params: {
  phoneNumber: string;
  countryCode: string;
  password: string;
}): Promise<{ token: string; csrfToken?: string; user: UserAccountProfile }> {
  const res = await apiJson<{ token: string; csrfToken?: string; user: UserAccountProfile }>('/api/auth/student/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

export async function registerInternationalStudent(params: {
  method: 'email' | 'international_mobile';
  fullName: string;
  email?: string;
  country: string;
  countryCode: string;
  phoneNumber?: string;
  classId: string;
  subject: string;
  learningMode: string;
  password: string;
  confirmPassword: string;
  firebaseEmailIdToken?: string;
}): Promise<{ token: string; csrfToken?: string; studentId: string; applicationId: string; user: UserAccountProfile }> {
  const res = await apiJson<{
    token: string;
    csrfToken?: string;
    studentId: string;
    applicationId: string;
    user: UserAccountProfile;
  }>('/api/auth/international/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

export async function loginInternationalStudent(params: {
  email?: string;
  phoneNumber?: string;
  countryCode?: string;
  password: string;
}): Promise<{ token: string; csrfToken?: string; user: UserAccountProfile }> {
  const res = await apiJson<{ token: string; csrfToken?: string; user: UserAccountProfile }>(
    '/api/auth/international/login',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  setApiSessionToken(res.token);
  return res;
}

export async function changePasswordApi(params: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{
  updated: boolean;
  sessionsRevoked: boolean;
  token: string;
  csrfToken?: string;
  user: UserAccountProfile;
}> {
  const res = await apiJson<{
    updated: boolean;
    sessionsRevoked: boolean;
    token: string;
    csrfToken?: string;
    user: UserAccountProfile;
  }>('/api/auth/change-password', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(params),
  });
  setApiSessionToken(res.token);
  return res;
}

export async function requestPasswordResetApi(params: {
  identifier: string;
  countryCode?: string;
  note?: string;
}): Promise<{ submitted: boolean; message: string }> {
  return apiJson('/api/auth/password-reset/request', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function completePasswordResetApi(params: {
  resetToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ reset: boolean; sessionsRevoked: boolean; role: string; message: string }> {
  return apiJson('/api/auth/password-reset/complete', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchStudentSelfProfile(): Promise<{
  profile: UserAccountProfile | null;
  studentRecord: Record<string, unknown> | null;
}> {
  return apiJson('/api/student/me', { authRequired: true });
}

export async function fetchStudentLearningAccess(): Promise<{
  authorized: boolean;
  uid: string;
  role: string;
  branchId: BranchId;
  curriculum: string;
  admissionStatus: string;
  unlockedModules: Array<{ id: string; label: string; route: string }>;
}> {
  return apiJson('/api/student/learning-access', { authRequired: true });
}

export async function fetchPublicSiteData(): Promise<PublicSiteData> {
  return apiJson<PublicSiteData>('/api/public/site-data');
}

export async function submitSampleTestApi(params: {
  studentName?: string;
  classLevel?: string;
  answers: Record<string, number>;
}): Promise<SampleTestSubmitResponse> {
  return apiJson<SampleTestSubmitResponse>('/api/public/sample-test/submit', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// ============================================================================
// MODULE 5 & 6: PUBLIC ENQUIRIES, ADMIN NOTIFICATIONS & ADMISSIONS
// ============================================================================

export async function submitPublicEnquiryApi(params: {
  studentName: string;
  phone: string;
  countryCode?: string;
  email?: string;
  program: string;
  board?: string;
  message?: string;
  branchName: string;
  studyMode: 'Offline Classroom' | 'Online / International';
  idempotencyKey?: string;
}): Promise<{
  enquiryId: string;
  applicationId?: string;
  notificationId?: string;
  admissionStatus: AdmissionStatus;
  deduplicated?: boolean;
}> {
  return apiJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchAdminNotifications(): Promise<{
  notifications: AdminNotificationItem[];
  counts: AdminNotificationCounts;
}> {
  return apiJson('/api/admin/notifications', { authRequired: true });
}

export async function markAdminNotificationRead(
  notificationId: string,
  read: boolean
): Promise<{ updated: boolean; read: boolean }> {
  return apiJson(`/api/admin/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
    authRequired: true,
    body: JSON.stringify({ read }),
  });
}

export async function fetchAdminAdmissions(status?: string): Promise<{
  applications: AdmissionApplicationItem[];
}> {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiJson(`/api/admin/admissions${q}`, { authRequired: true });
}

export async function approveAdminAdmission(
  applicationId: string,
  payload?: { branchId?: BranchId; classId?: string; batchId?: string; academicSession?: string }
): Promise<{
  approved: boolean;
  applicationId: string;
  studentId: string;
  admissionStatus: AdmissionStatus;
}> {
  return apiJson(`/api/admin/admissions/${encodeURIComponent(applicationId)}/approve`, {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(payload || {}),
  });
}

export async function rejectAdminAdmission(
  applicationId: string,
  reason: string
): Promise<{ rejected: boolean; admissionStatus: AdmissionStatus }> {
  return apiJson(`/api/admin/admissions/${encodeURIComponent(applicationId)}/reject`, {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify({ reason }),
  });
}

export async function convertEnquiryToAdmitted(
  applicationId: string,
  payload?: { branchId?: BranchId; classId?: string; batchId?: string; academicSession?: string }
): Promise<{ approved: boolean; studentId: string; admissionStatus: AdmissionStatus }> {
  return apiJson(`/api/admin/admissions/${encodeURIComponent(applicationId)}/convert`, {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(payload || {}),
  });
}

export async function fetchAdminStudents(): Promise<{ students: Array<Record<string, unknown>> }> {
  return apiJson('/api/admin/students', { authRequired: true });
}

export async function updateAdminStudent(
  studentId: string,
  payload: {
    branchId?: BranchId;
    classId?: string;
    batchId?: string;
    academicSession?: string;
    admissionStatus?: AdmissionStatus;
    accountStatus?: 'active' | 'suspended';
  }
): Promise<{ updated: boolean; studentId: string; admissionStatus: AdmissionStatus; accountStatus: string }> {
  return apiJson(`/api/admin/students/${encodeURIComponent(studentId)}`, {
    method: 'PATCH',
    authRequired: true,
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminAuditLogs(): Promise<{ logs: AuditLogItem[] }> {
  return apiJson('/api/admin/audit-logs', { authRequired: true });
}

export async function fetchAdminPasswordResets(): Promise<{ requests: PasswordResetRequestItem[] }> {
  return apiJson('/api/admin/password-resets', { authRequired: true });
}

export async function approveAdminPasswordReset(requestId: string): Promise<{
  approved: boolean;
  requestId: string;
  resetToken: string;
  resetPath: string;
  expiresAt: number;
}> {
  return apiJson(`/api/admin/password-resets/${encodeURIComponent(requestId)}/approve`, {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify({}),
  });
}

export async function rejectAdminPasswordReset(
  requestId: string,
  reason: string
): Promise<{ rejected: boolean; requestId: string }> {
  return apiJson(`/api/admin/password-resets/${encodeURIComponent(requestId)}/reject`, {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify({ reason }),
  });
}

export async function fetchAdminTeachers(): Promise<{ teachers: TeacherAccountSummary[] }> {
  return apiJson('/api/admin/teachers', { authRequired: true });
}

export async function createAdminTeacher(payload: {
  fullName: string;
  email?: string;
  phoneNumber?: string;
  countryCode?: string;
  subject?: string;
  branchId: BranchId;
  branchScope?: BranchId | 'all' | 'none';
  permissions?: string[];
}): Promise<{
  created: boolean;
  teacher: TeacherAccountSummary;
  onboardingToken: string;
  onboardingPath: string;
  expiresAt: number;
}> {
  return apiJson('/api/admin/teachers', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTeacher(
  uid: string,
  payload: {
    branchId?: BranchId;
    branchScope?: BranchId | 'all' | 'none';
    subject?: string;
    permissions?: string[];
    accountStatus?: 'active' | 'suspended';
  }
): Promise<{ updated: boolean; teacher: TeacherAccountSummary }> {
  return apiJson(`/api/admin/teachers/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    authRequired: true,
    body: JSON.stringify(payload),
  });
}

export async function fetchTeacherStudents(): Promise<{ students: TeacherStudentRosterItem[] }> {
  return apiJson('/api/teacher/students', { authRequired: true });
}

// ============================================================================
// ADMIN PUBLIC SITE & CONTENT CMS APIS
// ============================================================================

export async function updateAdminBranchesApi(
  branches: SiteBranchItem[]
): Promise<{ updated: boolean; branches: SiteBranchItem[] }> {
  return apiJson('/api/admin/site-config/branches', {
    method: 'PUT',
    authRequired: true,
    body: JSON.stringify({ branches }),
  });
}

export async function updateAdminContactApi(
  contact: SiteContactConfig
): Promise<{ updated: boolean; contact: SiteContactConfig }> {
  return apiJson('/api/admin/site-config/contact', {
    method: 'PUT',
    authRequired: true,
    body: JSON.stringify(contact),
  });
}

export async function saveAdminPosterApi(
  poster: Partial<SitePosterItem> & { title: string; imageBase64?: string }
): Promise<{ saved: boolean; id: string; posters: SitePosterItem[] }> {
  return apiJson('/api/admin/content/posters', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(poster),
  });
}

export async function deleteAdminPosterApi(id: string): Promise<{ deleted: boolean; posters: SitePosterItem[] }> {
  return apiJson(`/api/admin/content/posters/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    authRequired: true,
  });
}

export async function saveAdminCourseApi(
  course: Partial<SiteCourseItem> & { title: string }
): Promise<{ saved: boolean; id: string; courses: SiteCourseItem[] }> {
  return apiJson('/api/admin/content/courses', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(course),
  });
}

export async function deleteAdminCourseApi(id: string): Promise<{ deleted: boolean; courses: SiteCourseItem[] }> {
  return apiJson(`/api/admin/content/courses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    authRequired: true,
  });
}

export async function saveAdminTeacherApi(
  teacher: Partial<SiteTeacherItem> & { name: string; photoBase64?: string }
): Promise<{ saved: boolean; id: string; teachers: SiteTeacherItem[] }> {
  return apiJson('/api/admin/content/teachers', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(teacher),
  });
}

export async function deleteAdminTeacherApi(id: string): Promise<{ deleted: boolean; teachers: SiteTeacherItem[] }> {
  return apiJson(`/api/admin/content/teachers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    authRequired: true,
  });
}

export async function saveAdminVideoApi(
  video: Partial<SiteVideoItem> & { title: string }
): Promise<{ saved: boolean; id: string; videos: SiteVideoItem[] }> {
  return apiJson('/api/admin/content/videos', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(video),
  });
}

export async function deleteAdminVideoApi(id: string): Promise<{ deleted: boolean; videos: SiteVideoItem[] }> {
  return apiJson(`/api/admin/content/videos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    authRequired: true,
  });
}

export async function saveAdminSiteAnnouncementApi(
  ann: Partial<SiteAnnouncementItem> & { title: string; body: string }
): Promise<{ saved: boolean; id: string; announcements: SiteAnnouncementItem[] }> {
  return apiJson('/api/admin/content/announcements', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(ann),
  });
}

export async function deleteAdminSiteAnnouncementApi(
  id: string
): Promise<{ deleted: boolean; announcements: SiteAnnouncementItem[] }> {
  return apiJson(`/api/admin/content/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    authRequired: true,
  });
}

// ============================================================================
// AI, WHATSAPP & DISABLED-IN-PHASE-2 RAZORPAY
// ============================================================================

export async function generateQuestionsWithAI(params: {
  subject: string;
  classLevel: string;
  topic: string;
  curriculum: string;
  count: number;
  fileBase64?: string;
  fileMimeType?: string;
  sourceNotes?: string;
}): Promise<Omit<QuestionBankItem, 'id' | 'source' | 'status'>[]> {
  const data = await apiJson<{ questions?: Omit<QuestionBankItem, 'id' | 'source' | 'status'>[] }>(
    '/api/ai/generate-questions',
    {
      method: 'POST',
      authRequired: true,
      body: JSON.stringify(params),
    }
  );
  return data.questions || [];
}

export async function fetchAdaptiveRecommendations(params: {
  studentName: string;
  curriculum: string;
  weakTopics: string[];
  videoProgressSummary: Array<{ title: string; progressPct: number }>;
}): Promise<Array<{ topic: string; reason: string; nextAction: string; priority: string }>> {
  const data = await apiJson<{
    recommendations?: Array<{ topic: string; reason: string; nextAction: string; priority: string }>;
  }>('/api/ai/adaptive-recommendations', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(params),
  });
  return data.recommendations || [];
}

export async function createRazorpayOrder(params: {
  amountInr: number;
  currency?: string;
  receipt?: string;
  notes?: Record<string, string>;
}): Promise<{ order: { id: string; amount: number; currency: string }; keyId: string }> {
  return apiJson('/api/payments/razorpay/create-order', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(params),
  });
}

export async function verifyRazorpaySignature(params: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<{ verified: boolean }> {
  return apiJson('/api/payments/razorpay/verify-signature', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(params),
  });
}

export async function dispatchWhatsAppMessage(params: {
  toPhone: string;
  message: string;
}): Promise<{ dispatched: boolean; messageId?: string; response?: unknown }> {
  return apiJson('/api/whatsapp/dispatch', {
    method: 'POST',
    authRequired: true,
    body: JSON.stringify(params),
  });
}
