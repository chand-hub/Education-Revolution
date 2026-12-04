import React, { createContext, useContext, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AccessGrantItem,
  AccessMode,
  AdminNotificationCounts,
  AdminNotificationItem,
  AdmissionApplicationItem,
  AnnouncementItem,
  AssignmentItem,
  AuditLogItem,
  AuthCapabilities,
  ExamSessionRecord,
  FeatureKey,
  IntegrationStatus,
  PublicEnquiryRecord,
  PublicSiteData,
  QuestionBankItem,
  RouteId,
  ScheduledCampaign,
  SimulationCatalogItem,
  StudentRecord,
  StudentVideoProgress,
  StudyMaterialItem,
  TimezoneCode,
  UserAccountProfile,
} from '../types';
import {
  INITIAL_ANNOUNCEMENTS,
  INITIAL_CAMPAIGNS,
  INITIAL_SIMULATIONS,
  INITIAL_STUDENTS,
  INITIAL_STUDY_MATERIALS,
} from '../data/instituteCatalog';
import { testFirestoreConnection } from '../services/firebase';
import {
  loadOrProvisionUserProfile,
  logoutSession,
  subscribeToAuth,
} from '../services/authService';
import {
  saveAnnouncementToFirestore,
  saveAssignmentToFirestore,
  saveCampaignToFirestore,
  saveFeatureConfigToFirestore,
  savePricingPlanToFirestore,
  saveQuestionToBank,
  saveSimulationToFirestore,
  saveStudentToFirestore,
  saveStudentVideoProgressToFirestore,
  saveStudyMaterialToFirestore,
  seedInstituteDatabase,
  subscribeCollectionSafe,
  subscribePublicEnquiries,
  updateStudentFeeInFirestore,
} from '../services/dbService';
import {
  fetchAdminAdmissions,
  fetchAdminAuditLogs,
  fetchAdminNotifications,
  fetchAdminStudents,
  fetchAuthCapabilities,
  fetchIntegrationStatus,
  fetchPublicSiteData,
  fetchServerSession,
  logoutServerSession,
} from '../services/apiService';
import { canAccessRoute } from '../services/authService';

export interface ClassPricingTier {
  label: string;
  testPrice: number;
  notesPrice: number;
  videoPrice: number;
  coursePrice: number;
}

interface AppContextValue {
  route: RouteId;
  navigate: (to: RouteId) => void;
  intendedRoute: RouteId | null;
  setIntendedRoute: (to: RouteId | null) => void;
  loginInitialMode: 'signin' | 'register';
  setLoginInitialMode: (mode: 'signin' | 'register') => void;
  openLogin: (mode?: 'signin' | 'register', targetAfterAuth?: RouteId | null) => void;
  requestProtectedNavigation: (target: RouteId) => boolean;
  publicSiteData: PublicSiteData | null;
  refreshPublicSiteData: () => Promise<void>;
  authReady: boolean;
  firebaseUser: User | null;
  currentUser: UserAccountProfile | null;
  setCurrentUser: React.Dispatch<React.SetStateAction<UserAccountProfile | null>>;
  firestoreStatus: 'checking' | 'connected' | 'offline' | 'error';
  integrationStatus: IntegrationStatus | null;
  authCapabilities: AuthCapabilities | null;
  adminNotifications: AdminNotificationItem[];
  adminNotificationCounts: AdminNotificationCounts;
  admissionApplications: AdmissionApplicationItem[];
  serverAuditLogs: AuditLogItem[];
  refreshAdminInbox: () => Promise<void>;
  signOut: () => Promise<void>;
  seedDatabase: () => Promise<void>;
  activeBranch: string;
  setActiveBranch: (branch: string) => void;
  studentCurriculum: 'cbse' | 'igcse';
  setStudentCurriculum: (c: 'cbse' | 'igcse') => void;
  timezone: TimezoneCode;
  setTimezone: (tz: TimezoneCode) => void;
  featureAccess: Record<FeatureKey, AccessMode>;
  setFeatureAccessMode: (key: FeatureKey, mode: AccessMode) => void;
  studentOverrides: Record<string, Record<FeatureKey, AccessMode>>;
  setStudentFeatureOverride: (studentKey: string, feature: FeatureKey, mode: AccessMode) => void;
  accessGrants: AccessGrantItem[];
  pricingTiers: Record<string, ClassPricingTier>;
  updatePricingTier: (tierKey: string, tier: ClassPricingTier) => void;
  students: StudentRecord[];
  addStudent: (student: StudentRecord) => void;
  updateStudentFeeStatus: (id: string, status: 'Paid' | 'Partial' | 'Unpaid') => void;
  announcements: AnnouncementItem[];
  addAnnouncement: (ann: Omit<AnnouncementItem, 'id' | 'date'>) => void;
  assignments: AssignmentItem[];
  addAssignment: (a: Omit<AssignmentItem, 'id' | 'authorUid'>) => Promise<void>;
  campaigns: ScheduledCampaign[];
  addCampaign: (c: Omit<ScheduledCampaign, 'id'>) => void;
  simulations: SimulationCatalogItem[];
  addSimulation: (sim: Omit<SimulationCatalogItem, 'id'>) => void;
  toggleSimulationEnabled: (id: string) => void;
  toggleSimulationPublished: (id: string) => void;
  activeSimId: string;
  launchSimulation: (simId: string) => void;
  activeLabSubject: 'All' | 'Physics' | 'Chemistry' | 'Biology';
  setActiveLabSubject: (s: 'All' | 'Physics' | 'Chemistry' | 'Biology') => void;
  studyMaterials: StudyMaterialItem[];
  addStudyMaterial: (m: Omit<StudyMaterialItem, 'id' | 'date'>) => void;
  activeVideoId: string;
  setActiveVideoId: (id: string) => void;
  videoProgress: Record<string, StudentVideoProgress>;
  saveVideoProgress: (videoId: string, progressPct: number, bookmarked: boolean, notes?: string) => Promise<void>;
  questionBank: QuestionBankItem[];
  saveQuestion: (q: Omit<QuestionBankItem, 'id'>) => Promise<void>;
  examSessions: ExamSessionRecord[];
  publicEnquiries: PublicEnquiryRecord[];
  toast: string | null;
  showToast: (msg: string) => void;
}

const VALID_ROUTES: RouteId[] = [
  'home',
  'login',
  'student',
  'international',
  'teacher',
  'teacher-analytics',
  'admin',
  'admin-students',
  'admin-fees',
  'exam',
  'library',
  'classroom',
  'videos',
  'science-lab',
  'sim-player',
];

function parseHashRoute(): RouteId {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0] as RouteId;
  return VALID_ROUTES.includes(raw) ? raw : 'home';
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [route, setRoute] = useState<RouteId>(parseHashRoute);
  const [intendedRoute, setIntendedRoute] = useState<RouteId | null>(null);
  const [loginInitialMode, setLoginInitialMode] = useState<'signin' | 'register'>('signin');
  const [publicSiteData, setPublicSiteData] = useState<PublicSiteData | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccountProfile | null>(null);
  const [firestoreStatus, setFirestoreStatus] = useState<'checking' | 'connected' | 'offline' | 'error'>('checking');
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);
  const [authCapabilities, setAuthCapabilities] = useState<AuthCapabilities | null>(null);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotificationItem[]>([]);
  const [adminNotificationCounts, setAdminNotificationCounts] = useState<AdminNotificationCounts>({
    unreadCount: 0,
    newEnquiriesCount: 0,
    newRegistrationsCount: 0,
    pendingApprovalsCount: 0,
  });
  const [admissionApplications, setAdmissionApplications] = useState<AdmissionApplicationItem[]>([]);
  const [serverAuditLogs, setServerAuditLogs] = useState<AuditLogItem[]>([]);

  const [activeBranch, setActiveBranch] = useState<string>('All Branches (Sobhan + Allalpatti)');
  const [studentCurriculum, setStudentCurriculum] = useState<'cbse' | 'igcse'>('cbse');
  const [timezone, setTimezone] = useState<TimezoneCode>('GST');

  const [featureAccess, setFeatureAccess] = useState<Record<FeatureKey, AccessMode>>({
    notes: 'free',
    tests: 'paid',
    live: 'paid',
    labs: 'free',
    videos: 'paid',
    recordings: 'paid',
  });

  const [studentOverrides, setStudentOverrides] = useState<Record<string, Record<FeatureKey, AccessMode>>>({
    riya: { notes: 'free', tests: 'paid', live: 'paid', labs: 'free', videos: 'paid', recordings: 'paid' },
    zara: { notes: 'free', tests: 'free', live: 'free', labs: 'free', videos: 'free', recordings: 'free' },
    kabir: { notes: 'free', tests: 'paid', live: 'free', labs: 'free', videos: 'paid', recordings: 'paid' },
  });
  const [accessGrants, setAccessGrants] = useState<AccessGrantItem[]>([]);

  const [pricingTiers, setPricingTiers] = useState<Record<string, ClassPricingTier>>({
    '4-8': { label: 'Classes 4–8 (Foundation)', testPrice: 299, notesPrice: 199, videoPrice: 499, coursePrice: 1200 },
    '9-10': { label: 'Classes 9–10 (Board Prep)', testPrice: 499, notesPrice: 299, videoPrice: 799, coursePrice: 1800 },
    '11-12': { label: 'Classes 11–12 (Biology / NEET)', testPrice: 699, notesPrice: 399, videoPrice: 999, coursePrice: 2500 },
    igcse: { label: 'International IGCSE / A-Level', testPrice: 1499, notesPrice: 999, videoPrice: 2499, coursePrice: 6500 },
  });

  const [students, setStudents] = useState<StudentRecord[]>(INITIAL_STUDENTS);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(INITIAL_ANNOUNCEMENTS);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [campaigns, setCampaigns] = useState<ScheduledCampaign[]>(INITIAL_CAMPAIGNS);
  const [simulations, setSimulations] = useState<SimulationCatalogItem[]>(INITIAL_SIMULATIONS);
  const [activeSimId, setActiveSimId] = useState<string>('sim-5');
  const [activeLabSubject, setActiveLabSubject] = useState<'All' | 'Physics' | 'Chemistry' | 'Biology'>('All');
  const [studyMaterials, setStudyMaterials] = useState<StudyMaterialItem[]>(INITIAL_STUDY_MATERIALS);
  const [activeVideoId, setActiveVideoId] = useState<string>('vid-1');
  const [videoProgress, setVideoProgress] = useState<Record<string, StudentVideoProgress>>({});
  const [questionBank, setQuestionBank] = useState<QuestionBankItem[]>([]);
  const [examSessions, setExamSessions] = useState<ExamSessionRecord[]>([]);
  const [publicEnquiries, setPublicEnquiries] = useState<PublicEnquiryRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onHashChange = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const refreshAdminInbox = async () => {
    try {
      const [notifRes, admRes, stuRes, logRes] = await Promise.all([
        fetchAdminNotifications(),
        fetchAdminAdmissions(),
        fetchAdminStudents(),
        fetchAdminAuditLogs(),
      ]);
      setAdminNotifications(notifRes.notifications);
      setAdminNotificationCounts(notifRes.counts);
      setAdmissionApplications(admRes.applications);
      setServerAuditLogs(logRes.logs);

      if (stuRes.students.length > 0) {
        const mappedServerStudents: StudentRecord[] = stuRes.students.map((row) => {
          const bId = String(row.branch_id || 'sobhan');
          const branchLabel: StudentRecord['branch'] =
            bId === 'allalpatti'
              ? 'Allalpatti Branch'
              : bId === 'online-global'
              ? 'Global Online'
              : 'Sobhan Branch';
          const status = String(row.admission_status || 'Pending Approval') as StudentRecord['admissionStatus'];
          return {
            id: String(row.student_id || ''),
            uid: row.uid ? String(row.uid) : undefined,
            rollNo: String(row.roll_no || row.student_id || ''),
            name: String(row.full_name || ''),
            classLevel: String(row.class_id || 'Class 12'),
            batch: String(row.batch_id || 'Pending Batch'),
            branch: branchLabel,
            branchId: (bId as StudentRecord['branchId']) || 'sobhan',
            curriculum: (String(row.curriculum || 'cbse') as StudentRecord['curriculum']) || 'cbse',
            enrollmentStatus:
              status === 'Admitted'
                ? 'enrolled'
                : row.account_status === 'suspended' || status === 'Inactive'
                ? 'suspended'
                : 'pending_review',
            admissionStatus: status,
            accountStatus: (row.account_status === 'suspended' ? 'suspended' : 'active'),
            academicSession: String(row.academic_session || '2026-27'),
            subject: row.subject ? String(row.subject) : undefined,
            email: row.email ? String(row.email) : undefined,
            registrationMethod: row.registration_method ? String(row.registration_method) : undefined,
            phoneVerified: Boolean(row.phone_verified),
            emailVerified: Boolean(row.email_verified),
            guardian: String(row.guardian_name || 'Parent / Guardian'),
            phone: String(row.phone_e164 || ''),
            attendance: '100%',
            feeStatus: 'Unpaid',
            feeAmount: bId === 'online-global' ? 6500 : 2500,
            feePaid: 0,
            feeDue: bId === 'online-global' ? 6500 : 2500,
          };
        });

        setStudents((prev) => {
          const existingMap = new Map(prev.map((s) => [s.id, s]));
          for (const srvStu of mappedServerStudents) {
            const cur = existingMap.get(srvStu.id);
            existingMap.set(srvStu.id, cur ? { ...cur, ...srvStu } : srvStu);
          }
          return Array.from(existingMap.values());
        });
      }
    } catch {
      // Silently ignore when non-admin or offline
    }
  };

  const refreshPublicSiteData = async () => {
    try {
      const data = await fetchPublicSiteData();
      setPublicSiteData(data);
    } catch {
      // Keep fallback data if offline
    }
  };

  useEffect(() => {
    let active = true;
    testFirestoreConnection().then((status) => {
      if (active) setFirestoreStatus(status);
    });
    fetchAuthCapabilities()
      .then((caps) => {
        if (active) setAuthCapabilities(caps);
      })
      .catch(() => {});
    fetchPublicSiteData()
      .then((data) => {
        if (active) setPublicSiteData(data);
      })
      .catch(() => {});

    const unsub = subscribeToAuth(async (fbUser) => {
      if (!active) return;
      setFirebaseUser(fbUser);
      if (!fbUser) {
        try {
          const srv = await fetchServerSession();
          if (!active) return;
          if (srv.authenticated && srv.user) {
            setCurrentUser({ ...srv.user, authSource: 'eri_session' });
            setStudentCurriculum(
              srv.user.curriculum === 'igcse' || srv.user.curriculum === 'a_level' ? 'igcse' : 'cbse'
            );
            if (srv.user.timezone && srv.user.timezone !== 'IST') {
              setTimezone(srv.user.timezone);
            }
            if (srv.user.role === 'admin' || srv.user.role === 'teacher') {
              fetchIntegrationStatus()
                .then((s) => {
                  if (active) setIntegrationStatus(s);
                })
                .catch(() => {});
            } else {
              setIntegrationStatus(null);
            }
          } else {
            setCurrentUser((prev) => (prev?.authSource === 'eri_session' ? prev : null));
            setIntegrationStatus(null);
          }
        } catch {
          setCurrentUser((prev) => (prev?.authSource === 'eri_session' ? prev : null));
        } finally {
          if (active) setAuthReady(true);
        }
        return;
      }
      try {
        let resolvedRole: string | undefined;
        const srv = await fetchServerSession().catch(() => ({ authenticated: false, user: undefined }));
        if (srv.authenticated && srv.user && srv.user.uid === fbUser.uid) {
          if (!active) return;
          resolvedRole = srv.user.role;
          setCurrentUser({ ...srv.user, authSource: 'eri_session' });
        } else {
          const profile = await loadOrProvisionUserProfile(fbUser);
          if (!active) return;
          resolvedRole = profile.role;
          setCurrentUser({ ...profile, authSource: 'firebase' });
          setStudentCurriculum(
            profile.curriculum === 'igcse' || profile.curriculum === 'a_level' ? 'igcse' : 'cbse'
          );
          if (profile.timezone !== 'IST') {
            setTimezone(profile.timezone);
          }
        }
        if ((fbUser.emailVerified || fbUser.phoneNumber) && (resolvedRole === 'admin' || resolvedRole === 'teacher')) {
          fetchIntegrationStatus()
            .then((s) => {
              if (active) setIntegrationStatus(s);
            })
            .catch(() => {});
        } else {
          setIntegrationStatus(null);
        }
      } catch (err) {
        console.error('Failed loading user profile:', err);
      } finally {
        if (active) setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Poll / load admin notifications, admission applications & server students when admin is signed in
  useEffect(() => {
    if (currentUser?.role !== 'admin') {
      setAdminNotifications([]);
      setAdmissionApplications([]);
      setServerAuditLogs([]);
      return;
    }
    void refreshAdminInbox();
    void fetchIntegrationStatus().then(setIntegrationStatus).catch(() => {});
    const timer = window.setInterval(() => {
      void refreshAdminInbox();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [currentUser?.uid, currentUser?.role]);

  // Phase 2 Real-time Firestore Subscriptions for verified Firebase users
  useEffect(() => {
    if (!currentUser || !firebaseUser || (!currentUser.emailVerified && !currentUser.phoneVerified)) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeCollectionSafe('featureConfig', (docs) => {
        if (!docs.length) return;
        setFeatureAccess((prev) => {
          const next = { ...prev };
          for (const d of docs) {
            const k = d.id as FeatureKey;
            if (k in next && (d.mode === 'free' || d.mode === 'paid' || d.mode === 'locked')) {
              next[k] = d.mode as AccessMode;
            }
          }
          return next;
        });
      })
    );

    unsubs.push(
      subscribeCollectionSafe('pricingPlans', (docs) => {
        if (!docs.length) return;
        setPricingTiers((prev) => {
          const next = { ...prev };
          for (const d of docs) {
            next[d.id] = {
              label: String(d.label || prev[d.id]?.label || d.id),
              testPrice: Number(d.testPrice ?? 0),
              notesPrice: Number(d.notesPrice ?? 0),
              videoPrice: Number(d.videoPrice ?? 0),
              coursePrice: Number(d.coursePrice ?? 0),
            };
          }
          return next;
        });
      })
    );

    unsubs.push(
      subscribeCollectionSafe('announcements', (docs) => {
        if (!docs.length) return;
        setAnnouncements(
          docs.map((d) => ({
            id: d.id,
            title: String(d.title || ''),
            target: String(d.targetBatch || 'All Batches'),
            date: 'Synced',
            body: String(d.body || ''),
            author: String(d.author || 'ERI Faculty'),
            branchId: d.branchId as AnnouncementItem['branchId'],
          }))
        );
      })
    );

    unsubs.push(
      subscribeCollectionSafe('simulations', (docs) => {
        if (!docs.length) return;
        setSimulations(
          docs.map((d) => ({
            id: d.id,
            title: String(d.title || ''),
            subject: (d.subject as SimulationCatalogItem['subject']) || 'Biology',
            classRange: String(d.classRange || 'Class 9–12'),
            curriculum: (d.curriculum as SimulationCatalogItem['curriculum']) || 'All',
            difficulty: (d.difficulty as SimulationCatalogItem['difficulty']) || 'Intermediate',
            mode: (d.mode as SimulationCatalogItem['mode']) || '3D',
            enabled: Boolean(d.enabled),
            published: Boolean(d.published),
            duration: String(d.duration || '15 min'),
            description: String(d.description || ''),
            formula: String(d.formula || ''),
            simPreset: (d.simPreset as SimulationCatalogItem['simPreset']) || 'h2o',
          }))
        );
      })
    );

    unsubs.push(
      subscribeCollectionSafe('studyMaterials', (docs) => {
        if (!docs.length) return;
        setStudyMaterials(
          docs.map((d) => ({
            id: d.id,
            title: String(d.title || ''),
            classLevel: String(d.classLevel || 'Class 12'),
            subject: String(d.subject || 'Biology'),
            type: (d.type as StudyMaterialItem['type']) || 'PDF Notes',
            author: String(d.author || 'ERI Faculty'),
            size: String(d.size || '2.0 MB'),
            pages: String(d.pages || 'Notes'),
            date: 'Synced',
            curriculum: (d.curriculum as StudyMaterialItem['curriculum']) || 'Both',
            previewText: String(d.previewText || ''),
          }))
        );
      })
    );

    unsubs.push(
      subscribeCollectionSafe('assignments', (docs) => {
        setAssignments(
          docs.map((d) => ({
            id: d.id,
            title: String(d.title || ''),
            batch: String(d.batch || ''),
            subject: String(d.subject || ''),
            dueDate: String(d.dueDate || ''),
            authorUid: String(d.authorUid || ''),
          }))
        );
      })
    );

    unsubs.push(
      subscribeCollectionSafe(
        'studentProgress',
        (docs) => {
          const map: Record<string, StudentVideoProgress> = {};
          for (const d of docs) {
            const vid = String(d.videoId || '');
            if (vid) {
              map[vid] = {
                progressId: d.id,
                studentUid: String(d.studentUid || ''),
                videoId: vid,
                progressPct: Number(d.progressPct || 0),
                bookmarked: Boolean(d.bookmarked),
                notes: d.notes ? String(d.notes) : undefined,
              };
            }
          }
          setVideoProgress(map);
        },
        currentUser.role === 'admin' ? undefined : { field: 'studentUid', value: currentUser.uid }
      )
    );

    unsubs.push(
      subscribeCollectionSafe(
        'questionBanks',
        (docs) => {
          setQuestionBank(
            docs.map((d) => ({
              id: d.id,
              type: d.type === 'subj' ? 'subj' : 'mcq',
              subject: String(d.subject || 'Biology'),
              classLevel: String(d.classLevel || 'Class 12'),
              topic: String(d.topic || ''),
              prompt: String(d.prompt || ''),
              options: Array.isArray(d.options) ? (d.options as string[]) : undefined,
              correctIdx: typeof d.correctIdx === 'number' ? d.correctIdx : undefined,
              rubric: d.rubric ? String(d.rubric) : undefined,
              source: d.source === 'ai_generated' ? 'ai_generated' : 'manual',
              status: d.status === 'draft' ? 'draft' : 'approved',
            }))
          );
        },
        currentUser.role === 'admin' ? undefined : { field: 'status', value: 'approved' }
      )
    );

    unsubs.push(
      subscribeCollectionSafe(
        'examSessions',
        (docs) => {
          setExamSessions(
            docs.map((d) => ({
              sessionId: d.id,
              studentUid: String(d.studentUid || ''),
              examTitle: String(d.examTitle || ''),
              subject: String(d.subject || ''),
              status: (d.status as ExamSessionRecord['status']) || 'submitted',
              score: Number(d.score || 0),
              maxScore: Number(d.maxScore || 0),
              integrityCount: Number(d.integrityCount || 0),
              weakTopics: Array.isArray(d.weakTopics) ? (d.weakTopics as string[]) : [],
            }))
          );
        },
        currentUser.role === 'admin' ? undefined : { field: 'studentUid', value: currentUser.uid }
      )
    );

    unsubs.push(
      subscribeCollectionSafe(
        'accessGrants',
        (docs) => {
          setAccessGrants(
            docs.map((d) => ({
              grantId: d.id,
              studentUid: String(d.studentUid || ''),
              resourceId: String(d.resourceId || ''),
              resourceType: (d.resourceType as AccessGrantItem['resourceType']) || 'module',
              status: (d.status as AccessGrantItem['status']) || 'free',
              grantedBy: String(d.grantedBy || ''),
              expiresAt: d.expiresAt ? String(d.expiresAt) : undefined,
            }))
          );
        },
        currentUser.role === 'admin' ? undefined : { field: 'studentUid', value: currentUser.uid }
      )
    );

    if (currentUser.role === 'admin') {
      unsubs.push(
        subscribeCollectionSafe('students', (docs) => {
          if (!docs.length) return;
          setStudents(
            docs.map((d) => ({
              id: d.id,
              uid: String(d.uid || ''),
              rollNo: String(d.rollNo || d.id),
              name: String(d.name || ''),
              classLevel: String(d.classLevel || ''),
              batch: String(d.batch || ''),
              branch: (d.branch as StudentRecord['branch']) || 'Sobhan Branch',
              branchId: d.branchId as StudentRecord['branchId'],
              curriculum: d.curriculum as StudentRecord['curriculum'],
              enrollmentStatus: d.enrollmentStatus as StudentRecord['enrollmentStatus'],
              guardian: String(d.guardian || ''),
              phone: String(d.phone || ''),
              attendance: String(d.attendance || '100%'),
              feeStatus: (d.feeStatus as StudentRecord['feeStatus']) || 'Paid',
              feeAmount: Number(d.feeAmount || 0),
              feePaid: Number(d.feePaid || 0),
              feeDue: Number(d.feeDue || 0),
              paymentMethod: d.paymentMethod ? String(d.paymentMethod) : undefined,
              lastPaidDate: d.lastPaidDate ? String(d.lastPaidDate) : undefined,
              receiptNo: d.receiptNo ? String(d.receiptNo) : undefined,
            }))
          );
        })
      );

      unsubs.push(
        subscribeCollectionSafe('campaigns', (docs) => {
          if (!docs.length) return;
          setCampaigns(
            docs.map((d) => ({
              id: d.id,
              title: String(d.title || ''),
              scheduleLabel: String(d.scheduleLabel || ''),
              targetGroup: String(d.targetGroup || ''),
              status: (d.status as ScheduledCampaign['status']) || 'Scheduled',
            }))
          );
        })
      );

      unsubs.push(subscribePublicEnquiries(setPublicEnquiries));
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [currentUser]);

  const navigate = (to: RouteId) => {
    window.location.hash = `#/${to}`;
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openLogin = (mode: 'signin' | 'register' = 'signin', targetAfterAuth: RouteId | null = null) => {
    setLoginInitialMode(mode);
    setIntendedRoute(targetAfterAuth);
    navigate('login');
  };

  const requestProtectedNavigation = (target: RouteId): boolean => {
    if (currentUser && canAccessRoute(target, currentUser).allowed) {
      setIntendedRoute(null);
      navigate(target);
      return true;
    }
    setIntendedRoute(target);
    return false;
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3600);
  };

  const signOut = async () => {
    await Promise.allSettled([logoutServerSession(false), logoutSession()]);
    setCurrentUser(null);
    setFirebaseUser(null);
    setAdminNotifications([]);
    setAdmissionApplications([]);
    setServerAuditLogs([]);
    navigate('login');
    showToast('Signed out securely.');
  };

  const seedDatabase = async () => {
    if (!currentUser || currentUser.role !== 'admin') {
      showToast('Admin privileges required to initialize Firestore catalog.');
      return;
    }
    await seedInstituteDatabase(currentUser.uid);
    showToast('Synced branches, students, pricing, lectures & 3D labs to Firestore.');
  };

  const setFeatureAccessMode = (key: FeatureKey, mode: AccessMode) => {
    setFeatureAccess((prev) => ({ ...prev, [key]: mode }));
    if (currentUser?.role === 'admin') {
      void saveFeatureConfigToFirestore(key, mode, currentUser.uid);
    }
  };

  const setStudentFeatureOverride = (studentKey: string, feature: FeatureKey, mode: AccessMode) => {
    setStudentOverrides((prev) => ({
      ...prev,
      [studentKey]: {
        ...(prev[studentKey] || featureAccess),
        [feature]: mode,
      },
    }));
  };

  const updatePricingTier = (tierKey: string, tier: ClassPricingTier) => {
    setPricingTiers((prev) => ({ ...prev, [tierKey]: tier }));
    if (currentUser?.role === 'admin') {
      void savePricingPlanToFirestore(tierKey, tier, currentUser.uid);
    }
  };

  const addStudent = (student: StudentRecord) => {
    setStudents((prev) => [student, ...prev]);
    if (currentUser?.role === 'admin') {
      void saveStudentToFirestore(student, currentUser.uid);
    }
  };

  const updateStudentFeeStatus = (id: string, status: 'Paid' | 'Partial' | 'Unpaid') => {
    const target = students.find((s) => s.id === id);
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const paid = status === 'Paid' ? s.feeAmount : status === 'Partial' ? Math.round(s.feeAmount / 2) : 0;
        return {
          ...s,
          feeStatus: status,
          feePaid: paid,
          feeDue: s.feeAmount - paid,
        };
      })
    );
    if (target && currentUser?.role === 'admin') {
      void updateStudentFeeInFirestore(target, status, currentUser.uid);
    }
  };

  const addAnnouncement = (ann: Omit<AnnouncementItem, 'id' | 'date'>) => {
    setAnnouncements((prev) => [
      {
        ...ann,
        id: `ann-${Date.now()}`,
        date: 'Just Now',
      },
      ...prev,
    ]);
    if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')) {
      void saveAnnouncementToFirestore(ann, currentUser.uid);
    }
  };

  const addAssignment = async (a: Omit<AssignmentItem, 'id' | 'authorUid'>) => {
    if (!currentUser) return;
    const id = await saveAssignmentToFirestore(a, currentUser.uid);
    setAssignments((prev) => [{ ...a, id, authorUid: currentUser.uid }, ...prev]);
  };

  const addCampaign = (c: Omit<ScheduledCampaign, 'id'>) => {
    setCampaigns((prev) => [{ ...c, id: `camp-${Date.now()}` }, ...prev]);
    if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')) {
      void saveCampaignToFirestore(c, currentUser.uid);
    }
  };

  const addSimulation = (sim: Omit<SimulationCatalogItem, 'id'>) => {
    const newSim: SimulationCatalogItem = { ...sim, id: `sim-${Date.now()}` };
    setSimulations((prev) => [newSim, ...prev]);
    if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')) {
      void saveSimulationToFirestore(newSim);
    }
  };

  const toggleSimulationEnabled = (id: string) => {
    setSimulations((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const updated = { ...s, enabled: !s.enabled };
        if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')) {
          void saveSimulationToFirestore(updated);
        }
        return updated;
      })
    );
  };

  const toggleSimulationPublished = (id: string) => {
    setSimulations((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const updated = { ...s, published: !s.published };
        if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')) {
          void saveSimulationToFirestore(updated);
        }
        return updated;
      })
    );
  };

  const launchSimulation = (simId: string) => {
    setActiveSimId(simId);
    navigate('sim-player');
  };

  const addStudyMaterial = (m: Omit<StudyMaterialItem, 'id' | 'date'>) => {
    setStudyMaterials((prev) => [
      {
        ...m,
        id: `mat-${Date.now()}`,
        date: 'Today',
      },
      ...prev,
    ]);
    if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')) {
      void saveStudyMaterialToFirestore(m, currentUser.uid);
    }
  };

  const saveVideoProgress = async (
    videoId: string,
    progressPct: number,
    bookmarked: boolean,
    notes?: string
  ) => {
    if (!currentUser) return;
    const progressId = `${currentUser.uid}_${videoId}`;
    const record: StudentVideoProgress = {
      progressId,
      studentUid: currentUser.uid,
      videoId,
      progressPct,
      bookmarked,
      notes,
    };
    setVideoProgress((prev) => ({ ...prev, [videoId]: record }));
    await saveStudentVideoProgressToFirestore(record);
  };

  const saveQuestion = async (q: Omit<QuestionBankItem, 'id'>) => {
    if (!currentUser) return;
    const id = await saveQuestionToBank(q, currentUser.uid);
    setQuestionBank((prev) => [{ ...q, id }, ...prev]);
  };

  return (
    <AppContext.Provider
      value={{
        route,
        navigate,
        intendedRoute,
        setIntendedRoute,
        loginInitialMode,
        setLoginInitialMode,
        openLogin,
        requestProtectedNavigation,
        publicSiteData,
        refreshPublicSiteData,
        authReady,
        firebaseUser,
        currentUser,
        setCurrentUser,
        firestoreStatus,
        integrationStatus,
        authCapabilities,
        adminNotifications,
        adminNotificationCounts,
        admissionApplications,
        serverAuditLogs,
        refreshAdminInbox,
        signOut,
        seedDatabase,
        activeBranch,
        setActiveBranch,
        studentCurriculum,
        setStudentCurriculum,
        timezone,
        setTimezone,
        featureAccess,
        setFeatureAccessMode,
        studentOverrides,
        setStudentFeatureOverride,
        accessGrants,
        pricingTiers,
        updatePricingTier,
        students,
        addStudent,
        updateStudentFeeStatus,
        announcements,
        addAnnouncement,
        assignments,
        addAssignment,
        campaigns,
        addCampaign,
        simulations,
        addSimulation,
        toggleSimulationEnabled,
        toggleSimulationPublished,
        activeSimId,
        launchSimulation,
        activeLabSubject,
        setActiveLabSubject,
        studyMaterials,
        addStudyMaterial,
        activeVideoId,
        setActiveVideoId,
        videoProgress,
        saveVideoProgress,
        questionBank,
        saveQuestion,
        examSessions,
        publicEnquiries,
        toast,
        showToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
