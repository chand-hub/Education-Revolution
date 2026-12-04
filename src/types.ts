export type RouteId =
  | 'home'
  | 'login'
  | 'student'
  | 'international'
  | 'teacher'
  | 'teacher-analytics'
  | 'admin'
  | 'admin-students'
  | 'admin-fees'
  | 'exam'
  | 'library'
  | 'classroom'
  | 'videos'
  | 'science-lab'
  | 'sim-player';

export type UserRole = 'admin' | 'teacher' | 'student' | 'international_student';
export type CurriculumType = 'cbse' | 'icse' | 'igcse' | 'a_level';
export type BranchId = 'sobhan' | 'allalpatti' | 'online-global';
export type AccountStatus = 'active' | 'suspended';
export type EnrollmentStatus = 'enrolled' | 'pending_review' | 'suspended';
export type AdmissionStatus =
  | 'New Enquiry'
  | 'OTP Verified'
  | 'Registration Completed'
  | 'Pending Approval'
  | 'Admitted'
  | 'Rejected'
  | 'Inactive';

export interface UserAccountProfile {
  uid: string;
  studentId?: string | null;
  email: string;
  emailVerified: boolean;
  phoneNumber?: string;
  countryCode?: string;
  phoneVerified?: boolean;
  displayName: string;
  role: UserRole;
  curriculum: CurriculumType;
  branchId: BranchId;
  branchScope?: 'all' | BranchId | 'none';
  batchId?: string;
  classId?: string;
  subject?: string;
  academicSession?: string;
  learningMode?: string;
  guardianName?: string;
  country?: string;
  registrationMethod?: string;
  admissionStatus?: AdmissionStatus;
  accountStatus: AccountStatus;
  enrollmentStatus: EnrollmentStatus;
  timezone: TimezoneCode | 'IST';
  authSource?: 'firebase' | 'eri_session';
  permissions?: string[];
}

export type FeatureKey = 'notes' | 'tests' | 'live' | 'labs' | 'videos' | 'recordings';
export type AccessMode = 'paid' | 'free' | 'locked';
export type AccessStatus = 'free' | 'paid' | 'locked' | 'purchased' | 'admin_granted' | 'expired';
export type TimezoneCode = 'GST' | 'GMT' | 'SGT' | 'EST';

export interface AccessGrantItem {
  grantId: string;
  studentUid: string;
  resourceId: string;
  resourceType: 'course' | 'notes' | 'video' | 'test' | 'assignment' | 'lab' | 'module';
  status: AccessStatus;
  grantedBy: string;
  expiresAt?: string;
}

export interface StudentRecord {
  id: string;
  uid?: string;
  rollNo: string;
  name: string;
  classLevel: string;
  batch: string;
  branch: 'Sobhan Branch' | 'Allalpatti Branch' | 'Global Online';
  branchId?: BranchId;
  curriculum?: CurriculumType;
  enrollmentStatus?: EnrollmentStatus;
  admissionStatus?: AdmissionStatus;
  accountStatus?: AccountStatus;
  academicSession?: string;
  subject?: string;
  email?: string;
  registrationMethod?: string;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  guardian: string;
  phone: string;
  attendance: string;
  feeStatus: 'Paid' | 'Partial' | 'Unpaid';
  feeAmount: number;
  feePaid: number;
  feeDue: number;
  paymentMethod?: string;
  lastPaidDate?: string;
  receiptNo?: string;
  avatar?: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  target: string;
  date: string;
  body: string;
  author: string;
  branchId?: 'all' | BranchId;
}

export interface AssignmentItem {
  id: string;
  title: string;
  batch: string;
  subject: string;
  dueDate: string;
  authorUid: string;
}

export interface ScheduledCampaign {
  id: string;
  title: string;
  scheduleLabel: string;
  targetGroup: string;
  status: 'Scheduled' | 'Queued' | 'Sent';
}

export interface SimulationCatalogItem {
  id: string;
  title: string;
  subject: 'Physics' | 'Chemistry' | 'Biology';
  classRange: string;
  curriculum: 'CBSE' | 'IGCSE' | 'All';
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  mode: '2D' | '3D' | 'Planned';
  enabled: boolean;
  published: boolean;
  duration: string;
  description: string;
  formula: string;
  simPreset: 'h2o' | 'carbon' | 'cell' | 'solenoid';
}

export interface VideoLectureItem {
  id: string;
  title: string;
  subject: 'Chemistry' | 'Biology' | 'Mathematics' | 'Physics' | 'English' | 'Social Science';
  classLevel: string;
  curriculum: 'CBSE (Domestic)' | 'IGCSE (International)';
  faculty: string;
  duration: string;
  progress: number;
  watchedLabel: string;
  thumbnail: string;
  chapter: string;
  topic?: string;
  objectives: string[];
  notesSummary: string;
}

export interface StudyMaterialItem {
  id: string;
  title: string;
  classLevel: string;
  subject: string;
  type: 'PDF Notes' | 'JPG Diagram' | 'Worksheet';
  author: string;
  size: string;
  pages: string;
  date: string;
  curriculum: 'CBSE' | 'IGCSE' | 'Both';
  previewText: string;
}

export interface QuestionBankItem {
  id: string;
  type: 'mcq' | 'subj';
  subject: string;
  classLevel: string;
  topic: string;
  prompt: string;
  options?: string[];
  correctIdx?: number;
  rubric?: string;
  source: 'manual' | 'ai_generated';
  status: 'draft' | 'approved';
}

export interface ExamSessionRecord {
  sessionId: string;
  studentUid: string;
  examTitle: string;
  subject: string;
  status: 'in_progress' | 'submitted' | 'flagged_review';
  score: number;
  maxScore: number;
  integrityCount: number;
  weakTopics?: string[];
}

export interface IntegrityEventRecord {
  eventId: string;
  sessionId: string;
  studentUid: string;
  eventType: 'consent_granted' | 'tab_switch' | 'fullscreen_exit' | 'appeal_requested';
  note: string;
  reviewStatus: 'logged' | 'pending_review' | 'cleared';
}

export interface StudentVideoProgress {
  progressId: string;
  studentUid: string;
  videoId: string;
  progressPct: number;
  bookmarked: boolean;
  notes?: string;
}

export interface PublicEnquiryRecord {
  id: string;
  studentName: string;
  phone: string;
  program: string;
  branchName: string;
  studyMode: 'Offline Classroom' | 'Online / International';
  status: 'new' | 'contacted' | 'enrolled';
}

export interface IntegrationStatus {
  geminiConfigured: boolean;
  razorpayConfigured: boolean;
  razorpayEnabled?: boolean;
  razorpayWebhookConfigured: boolean;
  whatsappConfigured: boolean;
  livekitConfigured: boolean;
  smsOtpConfigured?: boolean;
  smsProviderName?: string;
  internationalSmsEnabled?: boolean;
  emailNotificationsConfigured?: boolean;
  firebasePhoneClientEnabled?: boolean;
}

export interface AuthCapabilities {
  firebasePhoneClientEnabled: boolean;
  smsOtpConfigured: boolean;
  smsProviderName: string;
  internationalSmsEnabled: boolean;
  allowedSmsCountries: string[];
  emailVerificationEnabled: boolean;
  emailNotificationsConfigured: boolean;
  razorpayEnabled: boolean;
  livekitEnabled?: boolean;
  otpAuthDisabled?: boolean;
  adminAssistedResetEnabled?: boolean;
}

export interface IntegrationHealthServiceCheck {
  id:
    | 'database'
    | 'session'
    | 'firebaseAuth'
    | 'resend'
    | 'whatsapp'
    | 'livekit'
    | 'razorpay'
    | 'gemini'
    | 'twilio'
    | 'msg91';
  name: string;
  required: boolean;
  enabled: boolean;
  configured: boolean;
  operational: 'operational' | 'degraded' | 'disabled' | 'unconfigured';
  checkedAt: string;
  summary: string;
  detail?: string;
  latencyMs?: number;
}

export interface IntegrationHealthReport {
  overall: 'healthy' | 'degraded';
  runtime: 'cloudflare-pages-functions' | 'node-express';
  checkedAt: string;
  services: IntegrationHealthServiceCheck[];
}

export interface LiveKitTokenResponse {
  token: string;
  url: string;
  roomName: string;
  identity: string;
  canPublish: boolean;
}

export interface AdminNotificationItem {
  notification_id: string;
  idempotency_key: string;
  type:
    | 'new_enquiry'
    | 'indian_registration'
    | 'international_registration'
    | 'mobile_verified'
    | 'account_created'
    | 'password_reset_request'
    | 'teacher_onboarded';
  student_name: string;
  phone_number: string | null;
  country_code: string | null;
  email: string | null;
  registration_type: string;
  selected_course: string;
  branch_id: BranchId;
  verification_status: string;
  admission_status: AdmissionStatus;
  read: number;
  application_id: string | null;
  student_id: string | null;
  email_alert_status: string;
  created_at: string;
  updated_at: string;
}

export interface AdminNotificationCounts {
  unreadCount: number;
  newEnquiriesCount: number;
  newRegistrationsCount: number;
  pendingApprovalsCount: number;
}

export interface AdmissionApplicationItem {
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
  branch_id: BranchId;
  batch_id: string | null;
  academic_session: string | null;
  learning_mode: string | null;
  registration_method: string;
  phone_verified: number;
  email_verified: number;
  admission_status: AdmissionStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogItem {
  log_id: string;
  actor_uid: string;
  actor_role: string;
  action: string;
  target_path: string;
  branch_id: string | null;
  details: string | null;
  created_at: string;
}

export interface SiteBranchItem {
  id: string;
  name: string;
  shortName: string;
  address: string;
  timings: string;
  mapsUrl: string;
  phone: string;
  badge: string;
  accessibilityNote: string;
  ratingLabel: string;
}

export interface SiteContactConfig {
  phonePrimary: string;
  whatsappNumber: string;
  email: string;
  instagramUrl: string;
  youtubeUrl: string;
  facebookUrl: string;
  telegramUrl: string;
}

export interface SitePosterItem {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  imageUrl: string;
  ctaLabel: string;
  ctaAction: string;
  ctaTarget: string;
  accent: string;
  sortOrder: number;
}

export interface SiteCourseItem {
  id: string;
  tag: string;
  tagColor: string;
  title: string;
  boards: string;
  highlights: string[];
  feeSummary: string;
  overview: string;
  scheduleNote: string;
  imageUrl: string;
  sortOrder: number;
}

export interface SiteTeacherItem {
  id: string;
  name: string;
  role: string;
  subjects: string;
  experience: string;
  bio: string;
  photoUrl: string;
  introNotes: string;
  sortOrder: number;
}

export interface SiteVideoItem {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  teacherName: string;
  duration: string;
  thumbnailUrl: string;
  description: string;
  keyTopics: string[];
  isFeaturedPreview: boolean;
  sortOrder: number;
}

export interface SiteAnnouncementItem {
  id: string;
  title: string;
  category: string;
  dateLabel: string;
  body: string;
  ctaLabel: string;
}

export interface SampleTestQuestion {
  id: string;
  subject: string;
  classLevel: string;
  prompt: string;
  options: string[];
}

export interface SampleTestResultItem {
  id: string;
  subject: string;
  prompt: string;
  options: string[];
  selectedIdx: number;
  correctIdx: number;
  isCorrect: boolean;
  explanation: string;
}

export interface SampleTestSubmitResponse {
  attemptId: string;
  score: number;
  maxScore: number;
  percentage: number;
  submittedAt: string;
  results: SampleTestResultItem[];
}

export interface PublicSiteData {
  branches: SiteBranchItem[];
  contact: SiteContactConfig;
  posters: SitePosterItem[];
  courses: SiteCourseItem[];
  teachers: SiteTeacherItem[];
  videos: SiteVideoItem[];
  announcements: SiteAnnouncementItem[];
  sampleTestQuestions: SampleTestQuestion[];
}

export interface PasswordResetRequestItem {
  request_id: string;
  target_uid: string | null;
  requested_role: string;
  identifier_submitted: string;
  verification_note: string | null;
  status: 'pending' | 'token_issued' | 'completed' | 'rejected' | 'expired';
  token_expires_at: string | null;
  rejection_reason: string | null;
  consumed_at: string | null;
  created_at: string;
  full_name: string | null;
  student_id: string | null;
  account_role: UserRole | null;
  branch_id: BranchId | null;
  class_id: string | null;
  phone_e164: string | null;
  email: string | null;
}

export interface TeacherAccountSummary extends UserAccountProfile {
  hasPasswordSet: boolean;
  passwordUpdatedAt?: string | null;
}

export interface TeacherStudentRosterItem {
  studentId: string | null;
  uid?: string;
  fullName: string;
  classId: string;
  subject?: string;
  batchId: string;
  branchId: BranchId;
  academicSession?: string;
  curriculum: CurriculumType;
  admissionStatus: AdmissionStatus;
  accountStatus: AccountStatus;
  feeStatus?: string;
}



