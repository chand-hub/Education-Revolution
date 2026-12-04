import { randomHex } from './security';
import {
  AdmissionStatusValue,
  AuthAccountRow,
  D1Database,
  NotificationRow,
  OtpChallengeRow,
  PasswordResetRequestRow,
  ServerBranchId,
  ServerBranchScope,
  ServerRole,
} from './types';

let initializedDbs = new WeakSet<object>();

export class EriD1Store {
  public readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  nowIso(): string {
    return new Date().toISOString();
  }

  generateId(prefix: string): string {
    return `${prefix}_${Date.now()}_${randomHex(4)}`;
  }

  async ensureReady(): Promise<void> {
    if (initializedDbs.has(this.db)) return;

    const ddlStatements = [
      `CREATE TABLE IF NOT EXISTS auth_accounts (uid TEXT PRIMARY KEY, student_id TEXT UNIQUE, full_name TEXT NOT NULL, phone_e164 TEXT UNIQUE, country_code TEXT, email TEXT UNIQUE, password_hash TEXT, role TEXT NOT NULL, branch_id TEXT NOT NULL, branch_scope TEXT NOT NULL DEFAULT 'none', curriculum TEXT NOT NULL, class_id TEXT, subject TEXT, batch_id TEXT, academic_session TEXT, learning_mode TEXT, guardian_name TEXT, country TEXT, registration_method TEXT, phone_verified INTEGER NOT NULL DEFAULT 0, email_verified INTEGER NOT NULL DEFAULT 0, admission_status TEXT NOT NULL, account_status TEXT NOT NULL DEFAULT 'active', token_version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS otp_challenges (challenge_id TEXT PRIMARY KEY, phone_e164 TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL, provider TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5, verified INTEGER NOT NULL DEFAULT 0, verification_token TEXT, used INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS public_enquiries (enquiry_id TEXT PRIMARY KEY, idempotency_key TEXT UNIQUE, student_name TEXT NOT NULL, phone_e164 TEXT, phone_raw TEXT NOT NULL, country_code TEXT, email TEXT, program TEXT NOT NULL, board TEXT, message TEXT, branch_name TEXT NOT NULL, branch_id TEXT NOT NULL, study_mode TEXT NOT NULL, admission_status TEXT NOT NULL DEFAULT 'New Enquiry', created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS admission_applications (application_id TEXT PRIMARY KEY, student_id TEXT, uid TEXT, full_name TEXT NOT NULL, phone_e164 TEXT, country_code TEXT, email TEXT, guardian_name TEXT, class_id TEXT, subject TEXT, board TEXT, message TEXT, branch_id TEXT NOT NULL, batch_id TEXT, academic_session TEXT, learning_mode TEXT, registration_method TEXT NOT NULL, phone_verified INTEGER NOT NULL DEFAULT 0, email_verified INTEGER NOT NULL DEFAULT 0, admission_status TEXT NOT NULL, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS students (student_id TEXT PRIMARY KEY, uid TEXT UNIQUE, roll_no TEXT NOT NULL, full_name TEXT NOT NULL, phone_e164 TEXT, country_code TEXT, email TEXT, guardian_name TEXT, class_id TEXT NOT NULL, subject TEXT, branch_id TEXT NOT NULL, batch_id TEXT NOT NULL, academic_session TEXT NOT NULL, curriculum TEXT NOT NULL, registration_method TEXT, phone_verified INTEGER NOT NULL DEFAULT 0, email_verified INTEGER NOT NULL DEFAULT 0, admission_status TEXT NOT NULL, account_status TEXT NOT NULL DEFAULT 'active', fee_status TEXT NOT NULL DEFAULT 'Unpaid', fee_amount INTEGER NOT NULL DEFAULT 2500, fee_paid INTEGER NOT NULL DEFAULT 0, fee_due INTEGER NOT NULL DEFAULT 2500, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS notifications (notification_id TEXT PRIMARY KEY, idempotency_key TEXT UNIQUE NOT NULL, type TEXT NOT NULL, student_name TEXT NOT NULL, phone_number TEXT, country_code TEXT, email TEXT, registration_type TEXT NOT NULL, selected_course TEXT NOT NULL, branch_id TEXT NOT NULL, verification_status TEXT NOT NULL, admission_status TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, application_id TEXT, student_id TEXT, email_alert_status TEXT NOT NULL DEFAULT 'not_configured', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS audit_logs (log_id TEXT PRIMARY KEY, actor_uid TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, target_path TEXT NOT NULL, branch_id TEXT, details TEXT, created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS payment_orders (order_id TEXT PRIMARY KEY, uid TEXT NOT NULL, student_id TEXT, amount_paise INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', receipt TEXT, status TEXT NOT NULL DEFAULT 'created', payment_id TEXT, signature_verified INTEGER NOT NULL DEFAULT 0, webhook_event TEXT, notes_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS rate_limits (bucket_key TEXT PRIMARY KEY, hits_json TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_branches (id TEXT PRIMARY KEY, name TEXT NOT NULL, short_name TEXT NOT NULL, address TEXT NOT NULL, timings TEXT NOT NULL, maps_url TEXT NOT NULL, phone TEXT NOT NULL, badge TEXT NOT NULL, accessibility_note TEXT NOT NULL DEFAULT '', rating_label TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_contact (id TEXT PRIMARY KEY, phone_primary TEXT NOT NULL, whatsapp_number TEXT NOT NULL, email TEXT NOT NULL, instagram_url TEXT NOT NULL DEFAULT '', youtube_url TEXT NOT NULL DEFAULT '', facebook_url TEXT NOT NULL DEFAULT '', telegram_url TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_posters (id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT NOT NULL, badge TEXT NOT NULL, image_url TEXT NOT NULL DEFAULT '', cta_label TEXT NOT NULL, cta_action TEXT NOT NULL DEFAULT 'scroll_enquiry', cta_target TEXT NOT NULL DEFAULT '', accent TEXT NOT NULL DEFAULT 'navy', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_courses (id TEXT PRIMARY KEY, tag TEXT NOT NULL, tag_color TEXT NOT NULL DEFAULT 'blue', title TEXT NOT NULL, boards TEXT NOT NULL, highlights_json TEXT NOT NULL, fee_summary TEXT NOT NULL, overview TEXT NOT NULL, schedule_note TEXT NOT NULL, image_url TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_teachers (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, subjects TEXT NOT NULL, experience TEXT NOT NULL, bio TEXT NOT NULL, photo_url TEXT NOT NULL DEFAULT '', intro_notes TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_videos (id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, class_level TEXT NOT NULL, teacher_name TEXT NOT NULL, duration TEXT NOT NULL, thumbnail_url TEXT NOT NULL DEFAULT '', description TEXT NOT NULL, key_topics_json TEXT NOT NULL, is_featured_preview INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS site_announcements (id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, date_label TEXT NOT NULL, body TEXT NOT NULL, cta_label TEXT NOT NULL DEFAULT 'Enquire Now', created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS sample_test_questions (id TEXT PRIMARY KEY, subject TEXT NOT NULL, class_level TEXT NOT NULL, prompt TEXT NOT NULL, options_json TEXT NOT NULL, correct_idx INTEGER NOT NULL, explanation TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS sample_test_attempts (attempt_id TEXT PRIMARY KEY, student_name TEXT NOT NULL, class_level TEXT NOT NULL, score INTEGER NOT NULL, max_score INTEGER NOT NULL, percentage INTEGER NOT NULL, answers_json TEXT NOT NULL, created_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS password_reset_requests (request_id TEXT PRIMARY KEY, target_uid TEXT NOT NULL, requested_role TEXT NOT NULL, identifier_submitted TEXT NOT NULL, verification_note TEXT, status TEXT NOT NULL DEFAULT 'pending', token_hash TEXT, token_expires_at INTEGER, approved_by_uid TEXT, rejection_reason TEXT, consumed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS idx_pwr_target_uid ON password_reset_requests(target_uid)`,
      `CREATE INDEX IF NOT EXISTS idx_pwr_status ON password_reset_requests(status)`,
      `CREATE INDEX IF NOT EXISTS idx_pwr_token_hash ON password_reset_requests(token_hash)`,
    ];

    await this.db.batch(ddlStatements.map((sql) => this.db.prepare(sql)));
    await this.ensureColumn('auth_accounts', 'permissions_json', "TEXT NOT NULL DEFAULT '[]'");
    await this.ensureColumn('auth_accounts', 'failed_login_attempts', 'INTEGER NOT NULL DEFAULT 0');
    await this.ensureColumn('auth_accounts', 'last_failed_login_at', 'TEXT');
    await this.ensureColumn('auth_accounts', 'locked_until', 'INTEGER');
    await this.ensureColumn('auth_accounts', 'password_updated_at', 'TEXT');
    await this.seedPublicSiteDefaults();
    initializedDbs.add(this.db);
  }

  private async ensureColumn(tableName: string, columnName: string, columnDef: string): Promise<void> {
    const res = await this.db.prepare(`PRAGMA table_info(${tableName})`).all<{ name: string }>();
    if (!res.results.some((c) => c.name === columnName)) {
      await this.db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
    }
  }

  private async seedPublicSiteDefaults(): Promise<void> {
    const now = this.nowIso();

    const branchRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_branches').first<{ cnt: number }>();
    if (!branchRow || Number(branchRow.cnt) === 0) {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT OR IGNORE INTO site_branches (
              id, name, short_name, address, timings, maps_url, phone, badge, accessibility_note, rating_label, sort_order, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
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
          ),
        this.db
          .prepare(
            `INSERT OR IGNORE INTO site_branches (
              id, name, short_name, address, timings, maps_url, phone, badge, accessibility_note, rating_label, sort_order, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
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
          ),
      ]);
    }

    const contactRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_contact').first<{ cnt: number }>();
    if (!contactRow || Number(contactRow.cnt) === 0) {
      await this.db
        .prepare(
          `INSERT OR IGNORE INTO site_contact (
            id, phone_primary, whatsapp_number, email, instagram_url, youtube_url, facebook_url, telegram_url, updated_at
          ) VALUES ('default', ?, ?, ?, '', '', '', '', ?)`
        )
        .bind('+91 7319785754', '917319785754', 'educationrevolution90@gmail.com', now)
        .run();
    }

    const posterRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_posters').first<{ cnt: number }>();
    if (!posterRow || Number(posterRow.cnt) === 0) {
      const sql = `INSERT OR IGNORE INTO site_posters (
        id, title, subtitle, badge, image_url, cta_label, cta_action, cta_target, accent, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      await this.db.batch([
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
      ]);
    }

    const courseRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_courses').first<{ cnt: number }>();
    if (!courseRow || Number(courseRow.cnt) === 0) {
      const sql = `INSERT OR IGNORE INTO site_courses (
        id, tag, tag_color, title, boards, highlights_json, fee_summary, overview, schedule_note, image_url, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      await this.db.batch([
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
      ]);
    }

    const teacherRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_teachers').first<{ cnt: number }>();
    if (!teacherRow || Number(teacherRow.cnt) === 0) {
      const sql = `INSERT OR IGNORE INTO site_teachers (
        id, name, role, subjects, experience, bio, photo_url, intro_notes, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      await this.db.batch([
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
      ]);
    }

    const videoRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_videos').first<{ cnt: number }>();
    if (!videoRow || Number(videoRow.cnt) === 0) {
      const sql = `INSERT OR IGNORE INTO site_videos (
        id, title, subject, class_level, teacher_name, duration, thumbnail_url, description, key_topics_json, is_featured_preview, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      await this.db.batch([
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
        this.db.prepare(sql).bind(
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
        ),
      ]);
    }

    const annRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM site_announcements').first<{ cnt: number }>();
    if (!annRow || Number(annRow.cnt) === 0) {
      const sql = `INSERT OR IGNORE INTO site_announcements (id, title, category, date_label, body, cta_label, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`;
      await this.db.batch([
        this.db.prepare(sql).bind(
          'ann-site-1',
          'Admissions Open for 2026–27 Academic Session',
          'Admissions Notice',
          'Sobhan & Allalpatti',
          'New batches open for Classes 4–10 Foundation (CBSE/ICSE), Class 11–12 Biology, and Class 10 CBSE 2027 Crash Course. Submit an enquiry or register online.',
          'Enquire Now',
          now
        ),
        this.db.prepare(sql).bind(
          'ann-site-2',
          'Sobhan Campus Rated 4.2★ on Google Reviews',
          'Verified Institute Rating',
          '4.2 / 5 (5 Reviews)',
          'Located at Sobhan (Deeh Tola), Darbhanga (846005) — roughly a 3-minute drive from Manihas Kansi, with wheelchair-accessible entrance & parking.',
          'View on Maps',
          now
        ),
        this.db.prepare(sql).bind(
          'ann-site-3',
          'Allalpatti Branch — Smart Classroom Wing Active',
          'Branch Update',
          'Near Paras Hospital wali gali',
          'Students in central Darbhanga can attend offline smart-board sessions at Allalpatti near Paras Hospital wali gali alongside full Digital Portal access.',
          'Register Today',
          now
        ),
      ]);
    }

    const qRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM sample_test_questions').first<{ cnt: number }>();
    if (!qRow || Number(qRow.cnt) === 0) {
      const sql = `INSERT OR IGNORE INTO sample_test_questions (
        id, subject, class_level, prompt, options_json, correct_idx, explanation, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
      await this.db.batch([
        this.db.prepare(sql).bind(
          'sq-1',
          'Biology',
          'Class 10–12',
          'Which valve prevents backflow of oxygenated blood from the Left Ventricle into the Left Atrium?',
          JSON.stringify(['Tricuspid valve', 'Mitral (Bicuspid) valve', 'Pulmonary semilunar valve', 'Sinoatrial valve']),
          1,
          'The Mitral (Bicuspid) valve sits between the left atrium and left ventricle and prevents backflow during ventricular systole.',
          1
        ),
        this.db.prepare(sql).bind(
          'sq-2',
          'Biology',
          'Class 10',
          'Where does aerobic breakdown of pyruvate into CO₂, water, and maximum ATP take place in human cells?',
          JSON.stringify(['Cytoplasm', 'Alveoli', 'Mitochondria', 'Golgi apparatus']),
          2,
          'Pyruvate enters mitochondria for the Krebs cycle and oxidative phosphorylation, generating high ATP in aerobic respiration.',
          2
        ),
        this.db.prepare(sql).bind(
          'sq-3',
          'Mathematics',
          'Class 10',
          'If sin θ = 3/5 for an acute angle θ, what is the value of cos θ?',
          JSON.stringify(['4/5', '3/4', '5/4', '2/5']),
          0,
          'Using sin²θ + cos²θ = 1, cos θ = √(1 − 9/25) = √(16/25) = 4/5.',
          3
        ),
        this.db.prepare(sql).bind(
          'sq-4',
          'Science (Physics)',
          'Class 10',
          'A 12 V battery is connected across a 4 Ω resistor. What current flows through the resistor according to Ohm’s Law?',
          JSON.stringify(['0.33 A', '3 A', '8 A', '48 A']),
          1,
          'By Ohm’s Law I = V / R = 12 V / 4 Ω = 3 A.',
          4
        ),
        this.db.prepare(sql).bind(
          'sq-5',
          'Biology',
          'Class 10–12',
          'Which blood vessel carries oxygenated blood from the lungs back to the Left Atrium of the human heart?',
          JSON.stringify(['Pulmonary artery', 'Superior vena cava', 'Pulmonary vein', 'Aorta']),
          2,
          'Pulmonary veins are the only veins carrying oxygenated blood, returning it from the lungs to the left atrium.',
          5
        ),
      ]);
    }
  }

  async generateStudentId(): Promise<string> {
    const year = new Date().getFullYear();
    const stuRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM students').first<{ cnt: number }>();
    const accRow = await this.db.prepare('SELECT COUNT(*) AS cnt FROM auth_accounts').first<{ cnt: number }>();
    const seq = 2000 + Number(stuRow?.cnt || 0) + Number(accRow?.cnt || 0) + 1;
    return `ERI-${year}-${seq}-${randomHex(2).toUpperCase()}`;
  }

  async getAccountByUid(uid: string): Promise<AuthAccountRow | null> {
    return this.db.prepare('SELECT * FROM auth_accounts WHERE uid = ?').bind(uid).first<AuthAccountRow>();
  }

  async getAccountByPhone(phoneE164: string): Promise<AuthAccountRow | null> {
    return this.db.prepare('SELECT * FROM auth_accounts WHERE phone_e164 = ?').bind(phoneE164).first<AuthAccountRow>();
  }

  async getAccountByEmail(email: string): Promise<AuthAccountRow | null> {
    return this.db
      .prepare('SELECT * FROM auth_accounts WHERE LOWER(email) = LOWER(?)')
      .bind(email.trim())
      .first<AuthAccountRow>();
  }

  async hasInitializedAdmin(primaryAdminE164: string): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT uid FROM auth_accounts WHERE role = 'admin' AND phone_e164 = ? AND password_hash IS NOT NULL")
      .bind(primaryAdminE164)
      .first<{ uid: string }>();
    return Boolean(row);
  }

  async writeAuditLog(params: {
    actorUid: string;
    actorRole: string;
    action: string;
    targetPath: string;
    branchId?: string | null;
    details?: string | null;
  }): Promise<string> {
    const logId = this.generateId('audit');
    await this.db
      .prepare(
        `INSERT INTO audit_logs (log_id, actor_uid, actor_role, action, target_path, branch_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        logId,
        params.actorUid,
        params.actorRole,
        params.action,
        params.targetPath,
        params.branchId ?? null,
        params.details ?? null,
        this.nowIso()
      )
      .run();
    return logId;
  }

  async createNotificationIdempotent(input: {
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
  }): Promise<{ created: boolean; notification: NotificationRow }> {
    const existing = await this.db
      .prepare('SELECT * FROM notifications WHERE idempotency_key = ?')
      .bind(input.idempotencyKey)
      .first<NotificationRow>();
    if (existing) {
      return { created: false, notification: existing };
    }
    const now = this.nowIso();
    const id = this.generateId('notif');
    await this.db
      .prepare(
        `INSERT INTO notifications (
          notification_id, idempotency_key, type, student_name, phone_number, country_code, email,
          registration_type, selected_course, branch_id, verification_status, admission_status,
          read, application_id, student_id, email_alert_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      )
      .bind(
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
      )
      .run();
    const createdRow = (await this.db
      .prepare('SELECT * FROM notifications WHERE notification_id = ?')
      .bind(id)
      .first<NotificationRow>())!;
    return { created: true, notification: createdRow };
  }

  async getLatestOtpCooldownRemaining(phoneE164: string, purpose: OtpChallengeRow['purpose']): Promise<number> {
    const row = await this.db
      .prepare(`SELECT created_at FROM otp_challenges WHERE phone_e164 = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1`)
      .bind(phoneE164, purpose)
      .first<{ created_at: number }>();
    if (!row) return 0;
    const elapsedSec = Math.floor((Date.now() - row.created_at) / 1000);
    return elapsedSec < 60 ? 60 - elapsedSec : 0;
  }

  async insertOtpChallenge(row: OtpChallengeRow): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO otp_challenges (
          challenge_id, phone_e164, purpose, code_hash, provider, attempts, max_attempts,
          verified, verification_token, used, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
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
      )
      .run();
  }

  async getOtpChallenge(challengeId: string): Promise<OtpChallengeRow | null> {
    return this.db
      .prepare('SELECT * FROM otp_challenges WHERE challenge_id = ?')
      .bind(challengeId)
      .first<OtpChallengeRow>();
  }

  async consumeVerificationToken(
    token: string,
    phoneE164: string,
    purpose: OtpChallengeRow['purpose']
  ): Promise<boolean> {
    const row = await this.db
      .prepare(
        `SELECT * FROM otp_challenges
         WHERE verification_token = ? AND phone_e164 = ? AND purpose = ? AND verified = 1 AND used = 0`
      )
      .bind(token, phoneE164, purpose)
      .first<OtpChallengeRow>();
    if (!row) return false;
    if (Date.now() > row.expires_at + 10 * 60 * 1000) return false;
    await this.db.prepare('UPDATE otp_challenges SET used = 1 WHERE challenge_id = ?').bind(row.challenge_id).run();
    return true;
  }

  async listNotifications(branchScope: ServerBranchScope): Promise<NotificationRow[]> {
    if (branchScope === 'all') {
      const res = await this.db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100').all<NotificationRow>();
      return res.results;
    }
    const res = await this.db
      .prepare('SELECT * FROM notifications WHERE branch_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(branchScope)
      .all<NotificationRow>();
    return res.results;
  }

  async listAdmissions(branchScope: ServerBranchScope, statusFilter?: string) {
    if (branchScope === 'all') {
      if (statusFilter && statusFilter !== 'All') {
        return (
          await this.db
            .prepare('SELECT * FROM admission_applications WHERE admission_status = ? ORDER BY created_at DESC LIMIT 150')
            .bind(statusFilter)
            .all()
        ).results;
      }
      return (
        await this.db.prepare('SELECT * FROM admission_applications ORDER BY created_at DESC LIMIT 150').all()
      ).results;
    }
    if (statusFilter && statusFilter !== 'All') {
      return (
        await this.db
          .prepare(
            'SELECT * FROM admission_applications WHERE branch_id = ? AND admission_status = ? ORDER BY created_at DESC LIMIT 150'
          )
          .bind(branchScope, statusFilter)
          .all()
      ).results;
    }
    return (
      await this.db
        .prepare('SELECT * FROM admission_applications WHERE branch_id = ? ORDER BY created_at DESC LIMIT 150')
        .bind(branchScope)
        .all()
    ).results;
  }

  async listStudents(branchScope: ServerBranchScope) {
    if (branchScope === 'all') {
      return (await this.db.prepare('SELECT * FROM students ORDER BY updated_at DESC LIMIT 200').all()).results;
    }
    return (
      await this.db
        .prepare('SELECT * FROM students WHERE branch_id = ? ORDER BY updated_at DESC LIMIT 200')
        .bind(branchScope)
        .all()
    ).results;
  }

  async listAuditLogs(branchScope: ServerBranchScope) {
    if (branchScope === 'all') {
      return (await this.db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all()).results;
    }
    return (
      await this.db
        .prepare('SELECT * FROM audit_logs WHERE branch_id = ? OR branch_id IS NULL ORDER BY created_at DESC LIMIT 100')
        .bind(branchScope)
        .all()
    ).results;
  }

  async recordFailedLogin(uid: string, attempts: number, lockedUntil: number | null): Promise<void> {
    const now = this.nowIso();
    await this.db
      .prepare(
        `UPDATE auth_accounts
         SET failed_login_attempts = ?, last_failed_login_at = ?, locked_until = ?, updated_at = ?
         WHERE uid = ?`
      )
      .bind(attempts, now, lockedUntil, now, uid)
      .run();
  }

  async clearFailedLogins(uid: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE auth_accounts
         SET failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL
         WHERE uid = ?`
      )
      .bind(uid)
      .run();
  }

  async upgradePasswordHash(uid: string, newArgonHash: string): Promise<void> {
    const now = this.nowIso();
    await this.db
      .prepare('UPDATE auth_accounts SET password_hash = ?, password_updated_at = ?, updated_at = ? WHERE uid = ?')
      .bind(newArgonHash, now, now, uid)
      .run();
  }

  async listTeachers(branchScope: ServerBranchScope): Promise<AuthAccountRow[]> {
    if (branchScope === 'all') {
      return (
        await this.db.prepare("SELECT * FROM auth_accounts WHERE role = 'teacher' ORDER BY created_at DESC LIMIT 200").all<AuthAccountRow>()
      ).results;
    }
    return (
      await this.db
        .prepare("SELECT * FROM auth_accounts WHERE role = 'teacher' AND branch_id = ? ORDER BY created_at DESC LIMIT 200")
        .bind(branchScope)
        .all<AuthAccountRow>()
    ).results;
  }

  async createPasswordResetRequest(input: {
    targetUid: string;
    requestedRole: ServerRole;
    identifierSubmitted: string;
    verificationNote?: string | null;
    status?: PasswordResetRequestRow['status'];
    tokenHash?: string | null;
    tokenExpiresAt?: number | null;
    approvedByUid?: string | null;
  }): Promise<PasswordResetRequestRow> {
    const requestId = this.generateId('pwr');
    const now = this.nowIso();
    await this.db
      .prepare(
        `INSERT INTO password_reset_requests (
          request_id, target_uid, requested_role, identifier_submitted, verification_note,
          status, token_hash, token_expires_at, approved_by_uid, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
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
      )
      .run();
    return (await this.getPasswordResetRequest(requestId))!;
  }

  async getPasswordResetRequest(requestId: string): Promise<PasswordResetRequestRow | null> {
    return this.db
      .prepare('SELECT * FROM password_reset_requests WHERE request_id = ?')
      .bind(requestId)
      .first<PasswordResetRequestRow>();
  }

  async getPasswordResetRequestByTokenHash(tokenHash: string): Promise<PasswordResetRequestRow | null> {
    return this.db
      .prepare("SELECT * FROM password_reset_requests WHERE token_hash = ? AND status = 'token_issued'")
      .bind(tokenHash)
      .first<PasswordResetRequestRow>();
  }

  async listPasswordResetRequests(branchScope: ServerBranchScope) {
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
      return (await this.db.prepare(`${baseSelect} ORDER BY r.created_at DESC LIMIT 120`).all()).results;
    }
    return (
      await this.db.prepare(`${baseSelect} WHERE a.branch_id = ? ORDER BY r.created_at DESC LIMIT 120`).bind(branchScope).all()
    ).results;
  }

  async approvePasswordResetRequest(requestId: string, approvedByUid: string, tokenHash: string, expiresAt: number): Promise<void> {
    const now = this.nowIso();
    await this.db
      .prepare(
        `UPDATE password_reset_requests
         SET status = 'token_issued', approved_by_uid = ?, token_hash = ?, token_expires_at = ?, updated_at = ?
         WHERE request_id = ?`
      )
      .bind(approvedByUid, tokenHash, expiresAt, now, requestId)
      .run();
  }

  async rejectPasswordResetRequest(requestId: string, approvedByUid: string, reason: string): Promise<void> {
    const now = this.nowIso();
    await this.db
      .prepare(
        `UPDATE password_reset_requests
         SET status = 'rejected', approved_by_uid = ?, rejection_reason = ?, token_hash = NULL, token_expires_at = NULL, updated_at = ?
         WHERE request_id = ?`
      )
      .bind(approvedByUid, reason, now, requestId)
      .run();
  }

  async completePasswordResetRequest(requestId: string): Promise<void> {
    const now = this.nowIso();
    await this.db
      .prepare(
        `UPDATE password_reset_requests
         SET status = 'completed', token_hash = NULL, token_expires_at = NULL, consumed_at = ?, updated_at = ?
         WHERE request_id = ?`
      )
      .bind(now, now, requestId)
      .run();
  }

  async getPublicSiteData() {
    const branchesRes = await this.db
      .prepare('SELECT * FROM site_branches ORDER BY sort_order ASC, id ASC')
      .all<Record<string, unknown>>();
    const contact = (await this.db
      .prepare("SELECT * FROM site_contact WHERE id = 'default'")
      .first<Record<string, unknown>>()) || {
      id: 'default',
      phone_primary: '+91 7319785754',
      whatsapp_number: '917319785754',
      email: 'educationrevolution90@gmail.com',
      instagram_url: '',
      youtube_url: '',
      facebook_url: '',
      telegram_url: '',
    };
    const postersRes = await this.db
      .prepare('SELECT * FROM site_posters ORDER BY sort_order ASC, created_at DESC')
      .all<Record<string, unknown>>();
    const coursesRes = await this.db
      .prepare('SELECT * FROM site_courses ORDER BY sort_order ASC, created_at DESC')
      .all<Record<string, unknown>>();
    const teachersRes = await this.db
      .prepare('SELECT * FROM site_teachers ORDER BY sort_order ASC, created_at DESC')
      .all<Record<string, unknown>>();
    const videosRes = await this.db
      .prepare('SELECT * FROM site_videos ORDER BY sort_order ASC, created_at DESC')
      .all<Record<string, unknown>>();
    const announcementsRes = await this.db
      .prepare('SELECT * FROM site_announcements ORDER BY created_at DESC')
      .all<Record<string, unknown>>();
    const sampleQuestionsRes = await this.db
      .prepare('SELECT id, subject, class_level, prompt, options_json, sort_order FROM sample_test_questions ORDER BY sort_order ASC')
      .all<Record<string, unknown>>();

    return {
      branches: branchesRes.results.map((b) => ({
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
      posters: postersRes.results.map((p) => ({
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
      courses: coursesRes.results.map((c) => ({
        id: c.id,
        tag: c.tag,
        tagColor: c.tag_color,
        title: c.title,
        boards: c.boards,
        highlights: JSON.parse(String(c.highlights_json || '[]')) as string[],
        feeSummary: c.fee_summary,
        overview: c.overview,
        scheduleNote: c.schedule_note,
        imageUrl: c.image_url,
        sortOrder: c.sort_order,
      })),
      teachers: teachersRes.results.map((t) => ({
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
      videos: videosRes.results.map((v) => ({
        id: v.id,
        title: v.title,
        subject: v.subject,
        classLevel: v.class_level,
        teacherName: v.teacher_name,
        duration: v.duration,
        thumbnailUrl: v.thumbnail_url,
        description: v.description,
        keyTopics: JSON.parse(String(v.key_topics_json || '[]')) as string[],
        isFeaturedPreview: Boolean(v.is_featured_preview),
        sortOrder: v.sort_order,
      })),
      announcements: announcementsRes.results.map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        dateLabel: a.date_label,
        body: a.body,
        ctaLabel: a.cta_label,
      })),
      sampleTestQuestions: sampleQuestionsRes.results.map((q) => ({
        id: q.id,
        subject: q.subject,
        classLevel: q.class_level,
        prompt: q.prompt,
        options: JSON.parse(String(q.options_json || '[]')) as string[],
      })),
    };
  }

  async getSampleTestQuestionsWithAnswers() {
    const res = await this.db
      .prepare('SELECT * FROM sample_test_questions ORDER BY sort_order ASC')
      .all<{
        id: string;
        subject: string;
        class_level: string;
        prompt: string;
        options_json: string;
        correct_idx: number;
        explanation: string;
        sort_order: number;
      }>();
    return res.results;
  }
}
