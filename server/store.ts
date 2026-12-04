import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type ServerRole = 'admin' | 'teacher' | 'student' | 'international_student';
export type ServerBranchId = 'sobhan' | 'allalpatti' | 'online-global';
export type ServerBranchScope = 'all' | ServerBranchId | 'none';
export type AdmissionStatusValue =
  | 'New Enquiry'
  | 'OTP Verified'
  | 'Registration Completed'
  | 'Pending Approval'
  | 'Admitted'
  | 'Rejected'
  | 'Inactive';

export interface AuthAccountRow {
  uid: string;
  student_id: string | null;
  full_name: string;
  phone_e164: string | null;
  country_code: string | null;
  email: string | null;
  password_hash: string | null;
  role: ServerRole;
  branch_id: ServerBranchId;
  branch_scope: ServerBranchScope;
  permissions_json?: string | null;
  curriculum: 'cbse' | 'icse' | 'igcse' | 'a_level';
  class_id: string | null;
  subject: string | null;
  batch_id: string | null;
  academic_session: string | null;
  learning_mode: string | null;
  guardian_name: string | null;
  country: string | null;
  registration_method: string | null;
  phone_verified: number;
  email_verified: number;
  admission_status: AdmissionStatusValue;
  account_status: 'active' | 'suspended';
  token_version: number;
  failed_login_attempts?: number;
  last_failed_login_at?: string | null;
  locked_until?: number | null;
  password_updated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PasswordResetRequestRow {
  request_id: string;
  target_uid: string;
  requested_role: ServerRole;
  identifier_submitted: string;
  verification_note: string | null;
  status: 'pending' | 'token_issued' | 'completed' | 'rejected' | 'expired';
  token_hash: string | null;
  token_expires_at: number | null;
  approved_by_uid: string | null;
  rejection_reason: string | null;
  consumed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationRow {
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
  branch_id: ServerBranchId;
  verification_status: string;
  admission_status: AdmissionStatusValue;
  read: number;
  application_id: string | null;
  student_id: string | null;
  email_alert_status: string;
  created_at: string;
  updated_at: string;
}

export interface AdmissionApplicationRow {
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
  learning_mode: string | null;
  registration_method: string;
  phone_verified: number;
  email_verified: number;
  admission_status: AdmissionStatusValue;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ServerStudentRow {
  student_id: string;
  uid: string | null;
  roll_no: string;
  full_name: string;
  phone_e164: string | null;
  country_code: string | null;
  email: string | null;
  guardian_name: string | null;
  class_id: string;
  subject: string | null;
  branch_id: ServerBranchId;
  batch_id: string;
  academic_session: string;
  curriculum: 'cbse' | 'icse' | 'igcse' | 'a_level';
  registration_method: string | null;
  phone_verified: number;
  email_verified: number;
  admission_status: AdmissionStatusValue;
  account_status: 'active' | 'suspended';
  fee_status: 'Paid' | 'Partial' | 'Unpaid';
  fee_amount: number;
  fee_paid: number;
  fee_due: number;
  created_at: string;
  updated_at: string;
}

export interface OtpChallengeRow {
  challenge_id: string;
  phone_e164: string;
  purpose: 'admin_reset' | 'student_register' | 'student_reset';
  code_hash: string;
  provider: string;
  attempts: number;
  max_attempts: number;
  verified: number;
  verification_token: string | null;
  used: number;
  expires_at: number;
  created_at: number;
}

export interface SiteBranchRow {
  id: string;
  name: string;
  short_name: string;
  address: string;
  timings: string;
  maps_url: string;
  phone: string;
  badge: string;
  accessibility_note: string;
  rating_label: string;
  sort_order: number;
  updated_at: string;
}

export interface SiteContactRow {
  id: string;
  phone_primary: string;
  whatsapp_number: string;
  email: string;
  instagram_url: string;
  youtube_url: string;
  facebook_url: string;
  telegram_url: string;
  updated_at: string;
}

export interface SitePosterRow {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  image_url: string;
  cta_label: string;
  cta_action: string;
  cta_target: string;
  accent: string;
  sort_order: number;
  created_at: string;
}

export interface SiteCourseRow {
  id: string;
  tag: string;
  tag_color: string;
  title: string;
  boards: string;
  highlights_json: string;
  fee_summary: string;
  overview: string;
  schedule_note: string;
  image_url: string;
  sort_order: number;
  created_at: string;
}

export interface SiteTeacherRow {
  id: string;
  name: string;
  role: string;
  subjects: string;
  experience: string;
  bio: string;
  photo_url: string;
  intro_notes: string;
  sort_order: number;
  created_at: string;
}

export interface SiteVideoRow {
  id: string;
  title: string;
  subject: string;
  class_level: string;
  teacher_name: string;
  duration: string;
  thumbnail_url: string;
  description: string;
  key_topics_json: string;
  is_featured_preview: number;
  sort_order: number;
  created_at: string;
}

export interface SiteAnnouncementRow {
  id: string;
  title: string;
  category: string;
  date_label: string;
  body: string;
  cta_label: string;
  created_at: string;
}

export interface SampleTestQuestionRow {
  id: string;
  subject: string;
  class_level: string;
  prompt: string;
  options_json: string;
  correct_idx: number;
  explanation: string;
  sort_order: number;
}

export class EriServerStore {
  public readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolved =
      dbPath || process.env.ERI_DB_PATH || path.resolve(process.cwd(), 'data', 'eri_auth_erp.sqlite');
    if (resolved !== ':memory:') {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
    }
    this.db = new DatabaseSync(resolved);
    this.initSchema();
    this.seedPublicSiteDefaults();
  }

  private ensureColumn(tableName: string, columnName: string, columnDef: string) {
    const cols = this.db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === columnName)) {
      this.db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
    }
  }

  private initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS auth_accounts (
        uid TEXT PRIMARY KEY,
        student_id TEXT UNIQUE,
        full_name TEXT NOT NULL,
        phone_e164 TEXT UNIQUE,
        country_code TEXT,
        email TEXT UNIQUE,
        password_hash TEXT,
        role TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        branch_scope TEXT NOT NULL DEFAULT 'none',
        curriculum TEXT NOT NULL,
        class_id TEXT,
        subject TEXT,
        batch_id TEXT,
        academic_session TEXT,
        learning_mode TEXT,
        guardian_name TEXT,
        country TEXT,
        registration_method TEXT,
        phone_verified INTEGER NOT NULL DEFAULT 0,
        email_verified INTEGER NOT NULL DEFAULT 0,
        admission_status TEXT NOT NULL,
        account_status TEXT NOT NULL DEFAULT 'active',
        token_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS otp_challenges (
        challenge_id TEXT PRIMARY KEY,
        phone_e164 TEXT NOT NULL,
        purpose TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        provider TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        verified INTEGER NOT NULL DEFAULT 0,
        verification_token TEXT,
        used INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS public_enquiries (
        enquiry_id TEXT PRIMARY KEY,
        idempotency_key TEXT UNIQUE,
        student_name TEXT NOT NULL,
        phone_e164 TEXT,
        phone_raw TEXT NOT NULL,
        country_code TEXT,
        email TEXT,
        program TEXT NOT NULL,
        branch_name TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        study_mode TEXT NOT NULL,
        admission_status TEXT NOT NULL DEFAULT 'New Enquiry',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admission_applications (
        application_id TEXT PRIMARY KEY,
        student_id TEXT,
        uid TEXT,
        full_name TEXT NOT NULL,
        phone_e164 TEXT,
        country_code TEXT,
        email TEXT,
        guardian_name TEXT,
        class_id TEXT,
        subject TEXT,
        branch_id TEXT NOT NULL,
        batch_id TEXT,
        academic_session TEXT,
        learning_mode TEXT,
        registration_method TEXT NOT NULL,
        phone_verified INTEGER NOT NULL DEFAULT 0,
        email_verified INTEGER NOT NULL DEFAULT 0,
        admission_status TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS students (
        student_id TEXT PRIMARY KEY,
        uid TEXT UNIQUE,
        roll_no TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone_e164 TEXT,
        country_code TEXT,
        email TEXT,
        guardian_name TEXT,
        class_id TEXT NOT NULL,
        subject TEXT,
        branch_id TEXT NOT NULL,
        batch_id TEXT NOT NULL,
        academic_session TEXT NOT NULL,
        curriculum TEXT NOT NULL,
        registration_method TEXT,
        phone_verified INTEGER NOT NULL DEFAULT 0,
        email_verified INTEGER NOT NULL DEFAULT 0,
        admission_status TEXT NOT NULL,
        account_status TEXT NOT NULL DEFAULT 'active',
        fee_status TEXT NOT NULL DEFAULT 'Unpaid',
        fee_amount INTEGER NOT NULL DEFAULT 2500,
        fee_paid INTEGER NOT NULL DEFAULT 0,
        fee_due INTEGER NOT NULL DEFAULT 2500,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        notification_id TEXT PRIMARY KEY,
        idempotency_key TEXT UNIQUE NOT NULL,
        type TEXT NOT NULL,
        student_name TEXT NOT NULL,
        phone_number TEXT,
        country_code TEXT,
        email TEXT,
        registration_type TEXT NOT NULL,
        selected_course TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        verification_status TEXT NOT NULL,
        admission_status TEXT NOT NULL,
        read INTEGER NOT NULL DEFAULT 0,
        application_id TEXT,
        student_id TEXT,
        email_alert_status TEXT NOT NULL DEFAULT 'not_configured',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        log_id TEXT PRIMARY KEY,
        actor_uid TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_path TEXT NOT NULL,
        branch_id TEXT,
        details TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_branches (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        address TEXT NOT NULL,
        timings TEXT NOT NULL,
        maps_url TEXT NOT NULL,
        phone TEXT NOT NULL,
        badge TEXT NOT NULL,
        accessibility_note TEXT NOT NULL DEFAULT '',
        rating_label TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_contact (
        id TEXT PRIMARY KEY,
        phone_primary TEXT NOT NULL,
        whatsapp_number TEXT NOT NULL,
        email TEXT NOT NULL,
        instagram_url TEXT NOT NULL DEFAULT '',
        youtube_url TEXT NOT NULL DEFAULT '',
        facebook_url TEXT NOT NULL DEFAULT '',
        telegram_url TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_posters (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        badge TEXT NOT NULL,
        image_url TEXT NOT NULL DEFAULT '',
        cta_label TEXT NOT NULL,
        cta_action TEXT NOT NULL DEFAULT 'scroll_enquiry',
        cta_target TEXT NOT NULL DEFAULT '',
        accent TEXT NOT NULL DEFAULT 'navy',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_courses (
        id TEXT PRIMARY KEY,
        tag TEXT NOT NULL,
        tag_color TEXT NOT NULL DEFAULT 'blue',
        title TEXT NOT NULL,
        boards TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        fee_summary TEXT NOT NULL,
        overview TEXT NOT NULL,
        schedule_note TEXT NOT NULL,
        image_url TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_teachers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        subjects TEXT NOT NULL,
        experience TEXT NOT NULL,
        bio TEXT NOT NULL,
        photo_url TEXT NOT NULL DEFAULT '',
        intro_notes TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_videos (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        class_level TEXT NOT NULL,
        teacher_name TEXT NOT NULL,
        duration TEXT NOT NULL,
        thumbnail_url TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL,
        key_topics_json TEXT NOT NULL,
        is_featured_preview INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_announcements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        date_label TEXT NOT NULL,
        body TEXT NOT NULL,
        cta_label TEXT NOT NULL DEFAULT 'Enquire Now',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sample_test_questions (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        class_level TEXT NOT NULL,
        prompt TEXT NOT NULL,
        options_json TEXT NOT NULL,
        correct_idx INTEGER NOT NULL,
        explanation TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS sample_test_attempts (
        attempt_id TEXT PRIMARY KEY,
        student_name TEXT NOT NULL,
        class_level TEXT NOT NULL,
        score INTEGER NOT NULL,
        max_score INTEGER NOT NULL,
        percentage INTEGER NOT NULL,
        answers_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_orders (
        order_id TEXT PRIMARY KEY,
        uid TEXT NOT NULL,
        student_id TEXT,
        amount_paise INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'INR',
        receipt TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'created',
        payment_id TEXT,
        signature_verified INTEGER NOT NULL DEFAULT 0,
        webhook_event TEXT,
        notes_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS password_reset_requests (
        request_id TEXT PRIMARY KEY,
        target_uid TEXT NOT NULL,
        requested_role TEXT NOT NULL,
        identifier_submitted TEXT NOT NULL,
        verification_note TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        token_hash TEXT,
        token_expires_at INTEGER,
        approved_by_uid TEXT,
        rejection_reason TEXT,
        consumed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pwr_target_uid ON password_reset_requests(target_uid);
      CREATE INDEX IF NOT EXISTS idx_pwr_status ON password_reset_requests(status);
      CREATE INDEX IF NOT EXISTS idx_pwr_token_hash ON password_reset_requests(token_hash);
    `);

    this.ensureColumn('public_enquiries', 'board', 'TEXT');
    this.ensureColumn('public_enquiries', 'message', 'TEXT');
    this.ensureColumn('admission_applications', 'board', 'TEXT');
    this.ensureColumn('admission_applications', 'message', 'TEXT');
    this.ensureColumn('auth_accounts', 'permissions_json', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn('auth_accounts', 'failed_login_attempts', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('auth_accounts', 'last_failed_login_at', 'TEXT');
    this.ensureColumn('auth_accounts', 'locked_until', 'INTEGER');
    this.ensureColumn('auth_accounts', 'password_updated_at', 'TEXT');
  }

  private seedPublicSiteDefaults() {
    const now = this.nowIso();

    const branchCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_branches').get() as { cnt: number }).cnt;
    if (branchCount === 0) {
      const insertBranch = this.db.prepare(
        `INSERT INTO site_branches (
          id, name, short_name, address, timings, maps_url, phone, badge, accessibility_note, rating_label, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insertBranch.run(
        'sobhan',
        'Sobhan Branch',
        'Sobhan (Deeh Tola), Darbhanga',
        'Sobhan (Deeh Tola), Darbhanga, Bihar, India (846005)',
        'Mon–Thu & Sat: 5:00 AM – 10:00 PM • Fri: Open 24 Hours',
        'https://maps.app.goo.gl/HMUZv9h1hhWWo5X5A',
        '+91 7319785754',
        'Headquarters • Est. 2020',
        '3-min drive from Manihas Kansi • Wheelchair-accessible entrance & parking',
        '4.2★ (5 Google Reviews)',
        1,
        now
      );
      insertBranch.run(
        'allalpatti',
        'Allalpatti Branch',
        'Allalpatti, Darbhanga',
        'Allalpatti, near Paras Hospital wali gali, Darbhanga, Bihar, India',
        'Mon–Sat: 6:00 AM – 8:00 PM IST',
        'https://www.google.com/maps/search/?api=1&query=Allalpatti+near+Paras+Hospital+wali+gali+Darbhanga+Bihar+India',
        '+91 7319785754',
        'Darbhanga Smart Wing',
        'Smart digital board classrooms near Paras Hospital wali gali',
        '',
        2,
        now
      );
    }

    const contactCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_contact').get() as { cnt: number }).cnt;
    if (contactCount === 0) {
      this.db
        .prepare(
          `INSERT INTO site_contact (
            id, phone_primary, whatsapp_number, email, instagram_url, youtube_url, facebook_url, telegram_url, updated_at
          ) VALUES ('default', ?, ?, ?, '', '', '', '', ?)`
        )
        .run('+91 7319785754', '917319785754', 'educationrevolution90@gmail.com', now);
    }

    const posterCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_posters').get() as { cnt: number }).cnt;
    if (posterCount === 0) {
      const insertPoster = this.db.prepare(
        `INSERT INTO site_posters (
          id, title, subtitle, badge, image_url, cta_label, cta_action, cta_target, accent, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insertPoster.run(
        'poster-respiration',
        'Respiration in Human — Class X 2027',
        'Concept-driven visual Biology lecture & board exam mastery by Chand Sir.',
        'Featured Batch • Class X 2027',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_7.30.17_PM_4b420b76.jpeg',
        'Watch Preview',
        'open_video_preview',
        'vid-respiration',
        'navy',
        1,
        now
      );
      insertPoster.run(
        'poster-crash-course',
        'CBSE 2027 Class 10 Crash Course',
        'Science & Mathematics focused revision, NCERT drills, and weekly CBT practice tests.',
        'CBSE 2027 Prep',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_8.21.35_PM_9cee7c0e.jpeg',
        'Explore Course',
        'open_course',
        'course-crash-10',
        'blue',
        2,
        now
      );
      insertPoster.run(
        'poster-bio-11-12',
        'Class 11–12 Biology Wing',
        'Concepts, anatomical diagrams, smart board models & rigorous Board preparation.',
        'Senior Secondary',
        '/assets/aistudio/classroom_pic__1__4faab833.png',
        'Explore Biology',
        'open_course',
        'course-bio-11-12',
        'emerald',
        3,
        now
      );
      insertPoster.run(
        'poster-foundation',
        'Classes 4–10 Foundation Courses',
        'Build a strong conceptual base in Maths, Science, Social Science & English (CBSE | ICSE).',
        'Strong Foundation',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_8.21.35_PM_9cee7c0e.jpeg',
        'Explore Foundation',
        'open_course',
        'course-found-4-10',
        'teal',
        4,
        now
      );
      insertPoster.run(
        'poster-batches',
        'Special Small Batches',
        'Small batch size, personal doubt clearing & regular assessment at Sobhan & Allalpatti.',
        '2026–27 Admissions',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_7.26.55_PM_a4a27543.jpeg',
        'Enquire Now',
        'scroll_enquiry',
        'Class 10 CBSE 2027 Crash Course',
        'violet',
        5,
        now
      );
      insertPoster.run(
        'poster-announcements',
        'Admissions Open • 2026–27 Session',
        'Enroll in Sobhan (Deeh Tola), Allalpatti, or Online Global classes. Verify via OTP & register today.',
        'Admission Open',
        '/assets/aistudio/classroom_pic__1__4faab833.png',
        'Register Now',
        'navigate_login',
        'login',
        'amber',
        6,
        now
      );
    }

    const courseCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_courses').get() as { cnt: number }).cnt;
    if (courseCount === 0) {
      const insertCourse = this.db.prepare(
        `INSERT INTO site_courses (
          id, tag, tag_color, title, boards, highlights_json, fee_summary, overview, schedule_note, image_url, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insertCourse.run(
        'course-found-4-10',
        'Classes 4–10',
        'blue',
        'Foundation Program',
        'CBSE | ICSE',
        JSON.stringify(['Mathematics, Science', 'Social Science, English', 'Weekly Chapter Assessments']),
        'Contact branch desk for current batch fee',
        'Structured multi-subject academic mentoring for Classes 4 to 10 building deep NCERT and ICSE conceptual clarity with smart board visual lessons.',
        'Offline batches at Sobhan (Deeh Tola) & Allalpatti + Online Digital Portal access',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_8.21.35_PM_9cee7c0e.jpeg',
        1,
        now
      );
      insertCourse.run(
        'course-bio-11-12',
        'Class 11–12',
        'green',
        'Biology',
        'CBSE | Board & NEET Base',
        JSON.stringify(['Concepts & Diagrams', 'Board Preparation', 'Human Physiology & Genetics']),
        'Contact branch desk for current batch fee',
        'Dedicated senior secondary Biology program led by Chand Sir covering NCERT line-by-line mastery, interactive human anatomy diagrams, and timed MCQ evaluation.',
        'Available at Sobhan & Allalpatti Branches + Digital Learning Notes & Videos',
        '/assets/aistudio/classroom_pic__1__4faab833.png',
        2,
        now
      );
      insertCourse.run(
        'course-crash-10',
        'Class 10',
        'amber',
        'CBSE 2027 Crash Course',
        'CBSE 2027 Board Focus',
        JSON.stringify(['Science & Mathematics', 'Revision & Practice', 'Sample Paper & CBT Drills']),
        'Contact branch desk for current batch fee',
        'Targeted Class 10 board exam preparation focusing on high-weightage Science (including Respiration in Human & Life Processes) and Mathematics problem-solving.',
        'Morning & Evening batches across Darbhanga campuses with recorded video support',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_7.30.17_PM_4b420b76.jpeg',
        3,
        now
      );
    }

    const teacherCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_teachers').get() as { cnt: number }).cnt;
    if (teacherCount === 0) {
      const insertTeacher = this.db.prepare(
        `INSERT INTO site_teachers (
          id, name, role, subjects, experience, bio, photo_url, intro_notes, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insertTeacher.run(
        'teacher-chand',
        'Chand Sir',
        'Founder & Lead Biology Educator',
        'Biology (Classes 11–12) • Class 10 Science',
        'Since 2020 at ERI Darbhanga',
        'Founder of Education Revolution Institute specializing in visual Human Physiology, Genetics, and NCERT Board Biology with interactive smart-board instruction.',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_7.26.55_PM_a4a27543.jpeg',
        'Focuses on visual diagram mastery—such as Human Heart double circulation and Respiratory pathways—so students retain mechanisms without rote memorization.',
        1,
        now
      );
      insertTeacher.run(
        'teacher-yusuf',
        'Yusuf sir',
        'Senior Faculty — Foundation & Mathematics',
        'Mathematics & Social Science (Classes 4–10)',
        'Foundation & Board Specialist',
        'Dedicated foundation mentor guiding Classes 4–10 CBSE and ICSE students through clear step-by-step Mathematics and interactive map-based learning.',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_8.21.35_PM_9cee7c0e.jpeg',
        'Combines smart-board map illustrations and structured algebra/trigonometry practice sheets for steady score improvement.',
        2,
        now
      );
    }

    const videoCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_videos').get() as { cnt: number }).cnt;
    if (videoCount === 0) {
      const insertVideo = this.db.prepare(
        `INSERT INTO site_videos (
          id, title, subject, class_level, teacher_name, duration, thumbnail_url, description, key_topics_json, is_featured_preview, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insertVideo.run(
        'vid-respiration',
        'Respiration in Human — Class X 2027 Preview',
        'Biology / Science',
        'Class 10',
        'Chand Sir',
        '18:40',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_7.30.17_PM_4b420b76.jpeg',
        'Visual breakdown of human respiratory tract, alveoli gas exchange, aerobic vs anaerobic respiration, and ATP yield for Class X 2027 board preparation.',
        JSON.stringify(['Nasal cavity to Alveoli pathway', 'Cellular respiration & ATP', 'Board exam diagram questions']),
        1,
        1,
        now
      );
      insertVideo.run(
        'vid-heart',
        'Human Heart Structure & Four Chambers — Smart Board Class',
        'Biology',
        'Class 10–12',
        'Chand Sir',
        '24:15',
        '/assets/aistudio/classroom_pic__1__4faab833.png',
        'Recorded smart-board classroom session covering Right & Left Atrium, Ventricles, Tricuspid/Mitral/Semilunar valves, Aorta, and Pulmonary circulation.',
        JSON.stringify(['Four heart chambers & septum', 'Tricuspid & Mitral valve flow', 'Pulmonary vs Systemic circuit']),
        1,
        2,
        now
      );
      insertVideo.run(
        'vid-india-geo',
        'India Geography & Foundation Classroom Session',
        'Social Science & Foundation',
        'Classes 4–10',
        'Yusuf sir',
        '21:10',
        '/assets/aistudio/WhatsApp_Image_2026-12-01_at_8.21.35_PM_9cee7c0e.jpeg',
        'Interactive map-based smart board classroom session helping foundation students visualize Indian states, physical features, and key board map points.',
        JSON.stringify(['Interactive India political & physical map', 'Board exam map-marking accuracy', 'Small-batch student Q&A']),
        0,
        3,
        now
      );
    }

    const annCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_announcements').get() as { cnt: number }).cnt;
    if (annCount === 0) {
      const insertAnn = this.db.prepare(
        `INSERT INTO site_announcements (id, title, category, date_label, body, cta_label, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      insertAnn.run(
        'ann-site-1',
        'Admissions Open for 2026–27 Academic Session',
        'Admissions Notice',
        'Sobhan & Allalpatti',
        'New batches open for Classes 4–10 Foundation (CBSE/ICSE), Class 11–12 Biology, and Class 10 CBSE 2027 Crash Course. Submit an enquiry or register online.',
        'Enquire Now',
        now
      );
      insertAnn.run(
        'ann-site-2',
        'Sobhan Campus Rated 4.2★ on Google Reviews',
        'Verified Institute Rating',
        '4.2 / 5 (5 Reviews)',
        'Located at Sobhan (Deeh Tola), Darbhanga (846005) — roughly a 3-minute drive from Manihas Kansi, with wheelchair-accessible entrance & parking.',
        'View on Maps',
        now
      );
      insertAnn.run(
        'ann-site-3',
        'Allalpatti Branch — Smart Classroom Wing Active',
        'Branch Update',
        'Near Paras Hospital wali gali',
        'Students in central Darbhanga can attend offline smart-board sessions at Allalpatti near Paras Hospital wali gali alongside full Digital Portal access.',
        'Register Today',
        now
      );
    }

    const qCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM sample_test_questions').get() as { cnt: number }).cnt;
    if (qCount === 0) {
      const insertQ = this.db.prepare(
        `INSERT INTO sample_test_questions (
          id, subject, class_level, prompt, options_json, correct_idx, explanation, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insertQ.run(
        'sq-1',
        'Biology',
        'Class 10–12',
        'Which valve prevents backflow of oxygenated blood from the Left Ventricle into the Left Atrium?',
        JSON.stringify(['Tricuspid valve', 'Mitral (Bicuspid) valve', 'Pulmonary semilunar valve', 'Sinoatrial valve']),
        1,
        'The Mitral (Bicuspid) valve sits between the left atrium and left ventricle and prevents backflow during ventricular systole.',
        1
      );
      insertQ.run(
        'sq-2',
        'Biology',
        'Class 10',
        'Where does aerobic breakdown of pyruvate into CO₂, water, and maximum ATP take place in human cells?',
        JSON.stringify(['Cytoplasm', 'Alveoli', 'Mitochondria', 'Golgi apparatus']),
        2,
        'Pyruvate enters mitochondria for the Krebs cycle and oxidative phosphorylation, generating high ATP in aerobic respiration.',
        2
      );
      insertQ.run(
        'sq-3',
        'Mathematics',
        'Class 10',
        'If sin θ = 3/5 for an acute angle θ, what is the value of cos θ?',
        JSON.stringify(['4/5', '3/4', '5/4', '2/5']),
        0,
        'Using sin²θ + cos²θ = 1, cos θ = √(1 − 9/25) = √(16/25) = 4/5.',
        3
      );
      insertQ.run(
        'sq-4',
        'Science (Physics)',
        'Class 10',
        'A 12 V battery is connected across a 4 Ω resistor. What current flows through the resistor according to Ohm’s Law?',
        JSON.stringify(['0.33 A', '3 A', '8 A', '48 A']),
        1,
        'By Ohm’s Law I = V / R = 12 V / 4 Ω = 3 A.',
        4
      );
      insertQ.run(
        'sq-5',
        'Biology',
        'Class 10–12',
        'Which blood vessel carries oxygenated blood from the lungs back to the Left Atrium of the human heart?',
        JSON.stringify(['Pulmonary artery', 'Superior vena cava', 'Pulmonary vein', 'Aorta']),
        2,
        'Pulmonary veins are the only veins carrying oxygenated blood, returning it from the lungs to the left atrium.',
        5
      );
    }
  }

  nowIso(): string {
    return new Date().toISOString();
  }

  generateId(prefix: string): string {
    return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  }

  generateStudentId(): string {
    const year = new Date().getFullYear();
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM students').get() as { cnt: number };
    const appRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM auth_accounts').get() as { cnt: number };
    const seq = 2000 + Number(row?.cnt || 0) + Number(appRow?.cnt || 0) + 1;
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `ERI-${year}-${seq}-${suffix}`;
  }

  getAccountByUid(uid: string): AuthAccountRow | null {
    return (this.db.prepare('SELECT * FROM auth_accounts WHERE uid = ?').get(uid) as unknown as AuthAccountRow) || null;
  }

  getAccountByPhone(phoneE164: string): AuthAccountRow | null {
    return (
      (this.db.prepare('SELECT * FROM auth_accounts WHERE phone_e164 = ?').get(phoneE164) as unknown as AuthAccountRow) ||
      null
    );
  }

  getAccountByEmail(email: string): AuthAccountRow | null {
    return (
      (this.db
        .prepare('SELECT * FROM auth_accounts WHERE LOWER(email) = LOWER(?)')
        .get(email.trim()) as unknown as AuthAccountRow) || null
    );
  }

  hasInitializedAdmin(primaryAdminE164: string): boolean {
    const row = this.db
      .prepare("SELECT uid FROM auth_accounts WHERE role = 'admin' AND phone_e164 = ? AND password_hash IS NOT NULL")
      .get(primaryAdminE164);
    return Boolean(row);
  }

  writeAuditLog(params: {
    actorUid: string;
    actorRole: string;
    action: string;
    targetPath: string;
    branchId?: string | null;
    details?: string | null;
  }) {
    const logId = this.generateId('audit');
    this.db
      .prepare(
        `INSERT INTO audit_logs (log_id, actor_uid, actor_role, action, target_path, branch_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        logId,
        params.actorUid,
        params.actorRole,
        params.action,
        params.targetPath,
        params.branchId ?? null,
        params.details ?? null,
        this.nowIso()
      );
    return logId;
  }

  createNotificationIdempotent(input: {
    idempotencyKey: string;
    type: NotificationRow['type'];
    studentName: string;
    phoneNumber?: string | null;
    countryCode?: string | null;
    email?: string | null;
    registrationType: string;
    selectedCourse: string;
    branchId: ServerBranchId;
    verificationStatus: string;
    admissionStatus: AdmissionStatusValue;
    applicationId?: string | null;
    studentId?: string | null;
    emailAlertStatus?: string;
  }): { created: boolean; notification: NotificationRow } {
    const existing = this.db
      .prepare('SELECT * FROM notifications WHERE idempotency_key = ?')
      .get(input.idempotencyKey) as unknown as NotificationRow | undefined;
    if (existing) {
      return { created: false, notification: existing };
    }
    const now = this.nowIso();
    const id = this.generateId('notif');
    this.db
      .prepare(
        `INSERT INTO notifications (
          notification_id, idempotency_key, type, student_name, phone_number, country_code, email,
          registration_type, selected_course, branch_id, verification_status, admission_status,
          read, application_id, student_id, email_alert_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.idempotencyKey,
        input.type,
        input.studentName,
        input.phoneNumber ?? null,
        input.countryCode ?? null,
        input.email ?? null,
        input.registrationType,
        input.selectedCourse,
        input.branchId,
        input.verificationStatus,
        input.admissionStatus,
        input.applicationId ?? null,
        input.studentId ?? null,
        input.emailAlertStatus || 'not_configured',
        now,
        now
      );
    const createdRow = this.db
      .prepare('SELECT * FROM notifications WHERE notification_id = ?')
      .get(id) as unknown as NotificationRow;
    return { created: true, notification: createdRow };
  }

  getLatestOtpCooldownRemaining(phoneE164: string, purpose: OtpChallengeRow['purpose']): number {
    const row = this.db
      .prepare(
        `SELECT created_at FROM otp_challenges WHERE phone_e164 = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1`
      )
      .get(phoneE164, purpose) as { created_at: number } | undefined;
    if (!row) return 0;
    const elapsedSec = Math.floor((Date.now() - row.created_at) / 1000);
    return elapsedSec < 60 ? 60 - elapsedSec : 0;
  }

  insertOtpChallenge(row: OtpChallengeRow) {
    this.db
      .prepare(
        `INSERT INTO otp_challenges (
          challenge_id, phone_e164, purpose, code_hash, provider, attempts, max_attempts,
          verified, verification_token, used, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        row.challenge_id,
        row.phone_e164,
        row.purpose,
        row.code_hash,
        row.provider,
        row.attempts,
        row.max_attempts,
        row.verified,
        row.verification_token,
        row.used,
        row.expires_at,
        row.created_at
      );
  }

  getOtpChallenge(challengeId: string): OtpChallengeRow | null {
    return (
      (this.db
        .prepare('SELECT * FROM otp_challenges WHERE challenge_id = ?')
        .get(challengeId) as unknown as OtpChallengeRow) || null
    );
  }

  consumeVerificationToken(token: string, phoneE164: string, purpose: OtpChallengeRow['purpose']): boolean {
    const row = this.db
      .prepare(
        `SELECT * FROM otp_challenges
         WHERE verification_token = ? AND phone_e164 = ? AND purpose = ? AND verified = 1 AND used = 0`
      )
      .get(token, phoneE164, purpose) as unknown as OtpChallengeRow | undefined;
    if (!row) return false;
    if (Date.now() > row.expires_at + 10 * 60 * 1000) return false;
    this.db.prepare('UPDATE otp_challenges SET used = 1 WHERE challenge_id = ?').run(row.challenge_id);
    return true;
  }

  listNotifications(branchScope: ServerBranchScope): NotificationRow[] {
    if (branchScope === 'all') {
      return this.db
        .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100')
        .all() as unknown as NotificationRow[];
    }
    return this.db
      .prepare('SELECT * FROM notifications WHERE branch_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(branchScope) as unknown as NotificationRow[];
  }

  listAdmissions(branchScope: ServerBranchScope, statusFilter?: string): AdmissionApplicationRow[] {
    if (branchScope === 'all') {
      if (statusFilter && statusFilter !== 'All') {
        return this.db
          .prepare('SELECT * FROM admission_applications WHERE admission_status = ? ORDER BY created_at DESC LIMIT 150')
          .all(statusFilter) as unknown as AdmissionApplicationRow[];
      }
      return this.db
        .prepare('SELECT * FROM admission_applications ORDER BY created_at DESC LIMIT 150')
        .all() as unknown as AdmissionApplicationRow[];
    }
    if (statusFilter && statusFilter !== 'All') {
      return this.db
        .prepare(
          'SELECT * FROM admission_applications WHERE branch_id = ? AND admission_status = ? ORDER BY created_at DESC LIMIT 150'
        )
        .all(branchScope, statusFilter) as unknown as AdmissionApplicationRow[];
    }
    return this.db
      .prepare('SELECT * FROM admission_applications WHERE branch_id = ? ORDER BY created_at DESC LIMIT 150')
      .all(branchScope) as unknown as AdmissionApplicationRow[];
  }

  listStudents(branchScope: ServerBranchScope): ServerStudentRow[] {
    if (branchScope === 'all') {
      return this.db
        .prepare('SELECT * FROM students ORDER BY updated_at DESC LIMIT 200')
        .all() as unknown as ServerStudentRow[];
    }
    return this.db
      .prepare('SELECT * FROM students WHERE branch_id = ? ORDER BY updated_at DESC LIMIT 200')
      .all(branchScope) as unknown as ServerStudentRow[];
  }

  listAuditLogs(branchScope: ServerBranchScope) {
    if (branchScope === 'all') {
      return this.db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all();
    }
    return this.db
      .prepare('SELECT * FROM audit_logs WHERE branch_id = ? OR branch_id IS NULL ORDER BY created_at DESC LIMIT 100')
      .all(branchScope);
  }

  recordFailedLogin(uid: string, attempts: number, lockedUntil: number | null) {
    const now = this.nowIso();
    this.db
      .prepare(
        `UPDATE auth_accounts
         SET failed_login_attempts = ?, last_failed_login_at = ?, locked_until = ?, updated_at = ?
         WHERE uid = ?`
      )
      .run(attempts, now, lockedUntil, now, uid);
  }

  clearFailedLogins(uid: string) {
    this.db
      .prepare(
        `UPDATE auth_accounts
         SET failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL
         WHERE uid = ?`
      )
      .run(uid);
  }

  upgradePasswordHash(uid: string, newArgonHash: string) {
    const now = this.nowIso();
    this.db
      .prepare('UPDATE auth_accounts SET password_hash = ?, password_updated_at = ?, updated_at = ? WHERE uid = ?')
      .run(newArgonHash, now, now, uid);
  }

  listTeachers(branchScope: ServerBranchScope): AuthAccountRow[] {
    if (branchScope === 'all') {
      return this.db
        .prepare("SELECT * FROM auth_accounts WHERE role = 'teacher' ORDER BY created_at DESC LIMIT 200")
        .all() as unknown as AuthAccountRow[];
    }
    return this.db
      .prepare("SELECT * FROM auth_accounts WHERE role = 'teacher' AND branch_id = ? ORDER BY created_at DESC LIMIT 200")
      .all(branchScope) as unknown as AuthAccountRow[];
  }

  createPasswordResetRequest(input: {
    targetUid: string;
    requestedRole: ServerRole;
    identifierSubmitted: string;
    verificationNote?: string | null;
    status?: PasswordResetRequestRow['status'];
    tokenHash?: string | null;
    tokenExpiresAt?: number | null;
    approvedByUid?: string | null;
  }): PasswordResetRequestRow {
    const requestId = this.generateId('pwr');
    const now = this.nowIso();
    this.db
      .prepare(
        `INSERT INTO password_reset_requests (
          request_id, target_uid, requested_role, identifier_submitted, verification_note,
          status, token_hash, token_expires_at, approved_by_uid, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        requestId,
        input.targetUid,
        input.requestedRole,
        input.identifierSubmitted,
        input.verificationNote ?? null,
        input.status || 'pending',
        input.tokenHash ?? null,
        input.tokenExpiresAt ?? null,
        input.approvedByUid ?? null,
        now,
        now
      );
    return this.getPasswordResetRequest(requestId)!;
  }

  getPasswordResetRequest(requestId: string): PasswordResetRequestRow | null {
    return (
      (this.db
        .prepare('SELECT * FROM password_reset_requests WHERE request_id = ?')
        .get(requestId) as unknown as PasswordResetRequestRow) || null
    );
  }

  getPasswordResetRequestByTokenHash(tokenHash: string): PasswordResetRequestRow | null {
    return (
      (this.db
        .prepare("SELECT * FROM password_reset_requests WHERE token_hash = ? AND status = 'token_issued'")
        .get(tokenHash) as unknown as PasswordResetRequestRow) || null
    );
  }

  listPasswordResetRequests(branchScope: ServerBranchScope) {
    const baseSelect = `
      SELECT
        r.request_id, r.target_uid, r.requested_role, r.identifier_submitted, r.verification_note,
        r.status, r.token_expires_at, r.approved_by_uid, r.rejection_reason, r.consumed_at,
        r.created_at, r.updated_at,
        a.full_name, a.student_id, a.role AS account_role, a.branch_id, a.class_id,
        a.phone_e164, a.email, a.account_status, a.admission_status
      FROM password_reset_requests r
      JOIN auth_accounts a ON a.uid = r.target_uid
    `;
    if (branchScope === 'all') {
      return this.db.prepare(`${baseSelect} ORDER BY r.created_at DESC LIMIT 120`).all();
    }
    return this.db.prepare(`${baseSelect} WHERE a.branch_id = ? ORDER BY r.created_at DESC LIMIT 120`).all(branchScope);
  }

  approvePasswordResetRequest(requestId: string, approvedByUid: string, tokenHash: string, expiresAt: number) {
    const now = this.nowIso();
    this.db
      .prepare(
        `UPDATE password_reset_requests
         SET status = 'token_issued', approved_by_uid = ?, token_hash = ?, token_expires_at = ?, updated_at = ?
         WHERE request_id = ?`
      )
      .run(approvedByUid, tokenHash, expiresAt, now, requestId);
  }

  rejectPasswordResetRequest(requestId: string, approvedByUid: string, reason: string) {
    const now = this.nowIso();
    this.db
      .prepare(
        `UPDATE password_reset_requests
         SET status = 'rejected', approved_by_uid = ?, rejection_reason = ?, token_hash = NULL, token_expires_at = NULL, updated_at = ?
         WHERE request_id = ?`
      )
      .run(approvedByUid, reason, now, requestId);
  }

  completePasswordResetRequest(requestId: string) {
    const now = this.nowIso();
    this.db
      .prepare(
        `UPDATE password_reset_requests
         SET status = 'completed', token_hash = NULL, token_expires_at = NULL, consumed_at = ?, updated_at = ?
         WHERE request_id = ?`
      )
      .run(now, now, requestId);
  }

  getPublicSiteData() {
    const branches = this.db
      .prepare('SELECT * FROM site_branches ORDER BY sort_order ASC, id ASC')
      .all() as unknown as SiteBranchRow[];
    const contact = (this.db
      .prepare("SELECT * FROM site_contact WHERE id = 'default'")
      .get() as unknown as SiteContactRow | undefined) || {
      id: 'default',
      phone_primary: '+91 7319785754',
      whatsapp_number: '917319785754',
      email: 'educationrevolution90@gmail.com',
      instagram_url: '',
      youtube_url: '',
      facebook_url: '',
      telegram_url: '',
      updated_at: this.nowIso(),
    };
    const posters = this.db
      .prepare('SELECT * FROM site_posters ORDER BY sort_order ASC, created_at DESC')
      .all() as unknown as SitePosterRow[];
    const coursesRows = this.db
      .prepare('SELECT * FROM site_courses ORDER BY sort_order ASC, created_at DESC')
      .all() as unknown as SiteCourseRow[];
    const teachers = this.db
      .prepare('SELECT * FROM site_teachers ORDER BY sort_order ASC, created_at DESC')
      .all() as unknown as SiteTeacherRow[];
    const videosRows = this.db
      .prepare('SELECT * FROM site_videos ORDER BY sort_order ASC, created_at DESC')
      .all() as unknown as SiteVideoRow[];
    const announcements = this.db
      .prepare('SELECT * FROM site_announcements ORDER BY created_at DESC')
      .all() as unknown as SiteAnnouncementRow[];
    const sampleQuestionsRows = this.db
      .prepare('SELECT id, subject, class_level, prompt, options_json, sort_order FROM sample_test_questions ORDER BY sort_order ASC')
      .all() as unknown as Array<{
      id: string;
      subject: string;
      class_level: string;
      prompt: string;
      options_json: string;
      sort_order: number;
    }>;

    return {
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        shortName: b.short_name,
        address: b.address,
        timings: b.timings,
        mapsUrl: b.maps_url,
        phone: b.phone,
        badge: b.badge,
        accessibilityNote: b.accessibility_note,
        ratingLabel: b.rating_label,
      })),
      contact: {
        phonePrimary: contact.phone_primary,
        whatsappNumber: contact.whatsapp_number,
        email: contact.email,
        instagramUrl: contact.instagram_url,
        youtubeUrl: contact.youtube_url,
        facebookUrl: contact.facebook_url,
        telegramUrl: contact.telegram_url,
      },
      posters: posters.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: p.subtitle,
        badge: p.badge,
        imageUrl: p.image_url,
        ctaLabel: p.cta_label,
        ctaAction: p.cta_action,
        ctaTarget: p.cta_target,
        accent: p.accent,
        sortOrder: p.sort_order,
      })),
      courses: coursesRows.map((c) => ({
        id: c.id,
        tag: c.tag,
        tagColor: c.tag_color,
        title: c.title,
        boards: c.boards,
        highlights: JSON.parse(c.highlights_json || '[]') as string[],
        feeSummary: c.fee_summary,
        overview: c.overview,
        scheduleNote: c.schedule_note,
        imageUrl: c.image_url,
        sortOrder: c.sort_order,
      })),
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.name,
        role: t.role,
        subjects: t.subjects,
        experience: t.experience,
        bio: t.bio,
        photoUrl: t.photo_url,
        introNotes: t.intro_notes,
        sortOrder: t.sort_order,
      })),
      videos: videosRows.map((v) => ({
        id: v.id,
        title: v.title,
        subject: v.subject,
        classLevel: v.class_level,
        teacherName: v.teacher_name,
        duration: v.duration,
        thumbnailUrl: v.thumbnail_url,
        description: v.description,
        keyTopics: JSON.parse(v.key_topics_json || '[]') as string[],
        isFeaturedPreview: Boolean(v.is_featured_preview),
        sortOrder: v.sort_order,
      })),
      announcements: announcements.map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        dateLabel: a.date_label,
        body: a.body,
        ctaLabel: a.cta_label,
      })),
      sampleTestQuestions: sampleQuestionsRows.map((q) => ({
        id: q.id,
        subject: q.subject,
        classLevel: q.class_level,
        prompt: q.prompt,
        options: JSON.parse(q.options_json || '[]') as string[],
      })),
    };
  }

  getSampleTestQuestionsWithAnswers(): SampleTestQuestionRow[] {
    return this.db
      .prepare('SELECT * FROM sample_test_questions ORDER BY sort_order ASC')
      .all() as unknown as SampleTestQuestionRow[];
  }
}
