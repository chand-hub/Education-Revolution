import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import {
  canAccessRoute,
  formatAuthError,
  getDefaultRouteForUser,
  loginWithGoogle,
} from '../services/authService';
import {
  completePasswordResetApi,
  fetchAdminStatus,
  loginAdminWithMobile,
  loginIndianStudent,
  loginInternationalStudent,
  loginTeacherWithPassword,
  registerIndianStudent,
  registerInternationalStudent,
  requestPasswordResetApi,
  setupSuperAdmin,
} from '../services/apiService';
import { BranchId, CurriculumType } from '../types';

type RoleTab = 'student' | 'teacher' | 'admin';
type StudentTrack = 'indian' | 'international';
type StudentMode = 'signin' | 'register' | 'forgot';
type IntlMethod = 'email' | 'international_mobile';

const ROLE_INFO: Record<RoleTab, { label: string; hint: string }> = {
  student: {
    label: 'Student',
    hint: 'Indian (+91 Mobile + Password) & International (IGCSE / A-Level) Scholars',
  },
  teacher: {
    label: 'Teacher',
    hint: 'Authorized Faculty — Attendance, Assignments & Live Studio',
  },
  admin: {
    label: 'Admin',
    hint: 'Multi-Branch ERP — Super Admin (+91 ******5754) & Verified Staff',
  },
};

const INTL_COUNTRIES: Array<{ name: string; code: string }> = [
  { name: 'United Arab Emirates', code: '+971' },
  { name: 'United Kingdom', code: '+44' },
  { name: 'Singapore', code: '+65' },
  { name: 'United States', code: '+1' },
  { name: 'Saudi Arabia', code: '+966' },
  { name: 'Qatar', code: '+974' },
  { name: 'Oman', code: '+968' },
  { name: 'Canada', code: '+1' },
  { name: 'Australia', code: '+61' },
];

function extractResetTokenFromHash(): string {
  const hash = typeof window !== 'undefined' ? window.location.hash : '';
  const qIndex = hash.indexOf('?');
  if (qIndex === -1) return '';
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  return params.get('resetToken')?.trim() || '';
}

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  valid: boolean;
} {
  if (!pw) return { score: 0, label: 'Enter password', valid: false };
  const hasMinLen = pw.length >= 8;
  const hasLower = /[a-z]/.test(pw);
  const hasUpper = /[A-Z]/.test(pw);
  const hasDigit = /\d/.test(pw);
  const hasSpecial = /[^A-Za-z0-9]/.test(pw);
  const score = [hasMinLen, hasLower, hasUpper, hasDigit, hasSpecial].filter(Boolean).length;
  const labels = ['Too weak', 'Weak', 'Fair', 'Almost strong', 'Strong', 'Very strong'];
  return {
    score,
    label: labels[score] || 'Weak',
    valid: hasMinLen && hasLower && hasUpper && hasDigit && hasSpecial,
  };
}

export const LoginPage: React.FC = () => {
  const {
    navigate,
    intendedRoute,
    setIntendedRoute,
    loginInitialMode,
    showToast,
    currentUser,
    setCurrentUser,
    signOut,
    authCapabilities,
    setStudentCurriculum,
  } = useApp();

  const [roleTab, setRoleTab] = useState<RoleTab>('student');
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  // Student track & mode
  const [studentTrack, setStudentTrack] = useState<StudentTrack>('indian');
  const [studentMode, setStudentMode] = useState<StudentMode>(loginInitialMode || 'signin');

  useEffect(() => {
    setStudentMode(loginInitialMode || 'signin');
  }, [loginInitialMode]);

  // Indian Student Login & Registration (3-step direct password wizard, no OTP)
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [stuFullName, setStuFullName] = useState('');
  const [stuPhone, setStuPhone] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [stuGuardian, setStuGuardian] = useState('');
  const [stuClass, setStuClass] = useState('Class 12');
  const [stuSubject, setStuSubject] = useState('Biology (Boards + NEET)');
  const [stuBranch, setStuBranch] = useState<BranchId>('sobhan');
  const [stuSession, setStuSession] = useState('2026-27');
  const [stuPassword, setStuPassword] = useState('');
  const [stuConfirmPassword, setStuConfirmPassword] = useState('');
  const [showStuPassword, setShowStuPassword] = useState(false);
  const [showStuConfirm, setShowStuConfirm] = useState(false);
  const [createdStudentId, setCreatedStudentId] = useState<string | null>(null);

  // Admin-Assisted Password Recovery & One-Time Token Completion State
  const [recoveryCountryCode, setRecoveryCountryCode] = useState('+91');
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryNote, setRecoveryNote] = useState('');
  const [recoverySubmittedMsg, setRecoverySubmittedMsg] = useState<string | null>(null);

  const [resetTokenInput, setResetTokenInput] = useState<string>(extractResetTokenFromHash);
  const [showTokenCompletePanel, setShowTokenCompletePanel] = useState<boolean>(() =>
    Boolean(extractResetTokenFromHash())
  );
  const [tokenNewPassword, setTokenNewPassword] = useState('');
  const [tokenConfirmPassword, setTokenConfirmPassword] = useState('');
  const [showTokenPassword, setShowTokenPassword] = useState(false);

  // International Student State
  const [intlMethod, setIntlMethod] = useState<IntlMethod>('email');
  const [intlSignInIdentifier, setIntlSignInIdentifier] = useState<'email' | 'mobile'>('email');
  const [intlFullName, setIntlFullName] = useState('');
  const [intlEmail, setIntlEmail] = useState('');
  const [intlCountry, setIntlCountry] = useState('United Arab Emirates');
  const [intlCountryCode, setIntlCountryCode] = useState('+971');
  const [intlPhone, setIntlPhone] = useState('');
  const [intlClass, setIntlClass] = useState('IGCSE Grade 10');
  const [intlSubject, setIntlSubject] = useState('Coordinated Sciences (0654) & Math');
  const [intlLearningMode, setIntlLearningMode] = useState('Live Interactive Online');
  const [intlPassword, setIntlPassword] = useState('');
  const [intlConfirmPassword, setIntlConfirmPassword] = useState('');
  const [showIntlPassword, setShowIntlPassword] = useState(false);

  // Teacher Login & Recovery State
  const [teacherMode, setTeacherMode] = useState<'signin' | 'forgot'>('signin');
  const [teacherIdentifier, setTeacherIdentifier] = useState('');
  const [teacherCountryCode, setTeacherCountryCode] = useState('+91');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPassword, setShowTeacherPassword] = useState(false);

  // Admin Super Admin (+91 7319785754) State
  const [adminStatus, setAdminStatus] = useState<{
    loaded: boolean;
    initialized: boolean;
    maskedMobile: string;
  }>({ loaded: false, initialized: true, maskedMobile: '+91 ******5754' });
  const [adminMode, setAdminMode] = useState<'signin' | 'forgot'>('signin');
  const [adminPhone, setAdminPhone] = useState('7319785754');
  const [adminFullName, setAdminFullName] = useState('ERI Super Administrator');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  useEffect(() => {
    fetchAdminStatus()
      .then((res) => {
        setAdminStatus({
          loaded: true,
          initialized: res.initialized,
          maskedMobile: res.maskedMobile,
        });
      })
      .catch(() => {
        setAdminStatus((prev) => ({ ...prev, loaded: true }));
      });
  }, []);

  useEffect(() => {
    const syncTokenFromHash = () => {
      const tok = extractResetTokenFromHash();
      if (tok) {
        setResetTokenInput(tok);
        setShowTokenCompletePanel(true);
        setAuthError(null);
        setInfoNotice('One-time password setup link detected. Choose your new strong password below.');
      }
    };
    window.addEventListener('hashchange', syncTokenFromHash);
    return () => window.removeEventListener('hashchange', syncTokenFromHash);
  }, []);

  const handleSwitchRole = (r: RoleTab) => {
    setRoleTab(r);
    setAuthError(null);
    setInfoNotice(null);
    setRecoverySubmittedMsg(null);
    if (r === 'admin') {
      fetchAdminStatus()
        .then((res) => setAdminStatus({ loaded: true, initialized: res.initialized, maskedMobile: res.maskedMobile }))
        .catch(() => {});
    }
  };

  const completeSignIn = (user: NonNullable<typeof currentUser>, msg?: string) => {
    setCurrentUser(user);
    setStudentCurriculum(user.curriculum === 'igcse' || user.curriculum === 'a_level' ? 'igcse' : 'cbse');
    if (msg) showToast(msg);
    if (intendedRoute && canAccessRoute(intendedRoute, user).allowed) {
      const dest = intendedRoute;
      setIntendedRoute(null);
      navigate(dest);
      return;
    }
    setIntendedRoute(null);
    navigate(getDefaultRouteForUser(user));
  };

  const handleGoogleLogin = async (overrideCurriculum?: CurriculumType) => {
    setBusy(true);
    setAuthError(null);
    setInfoNotice(null);
    try {
      const chosenCurriculum = overrideCurriculum || (studentTrack === 'international' ? 'igcse' : 'cbse');
      const profile = await loginWithGoogle({
        curriculum: chosenCurriculum,
        branchId: chosenCurriculum === 'igcse' || chosenCurriculum === 'a_level' ? 'online-global' : stuBranch,
      });
      completeSignIn(profile, `Signed in as ${profile.displayName} (${profile.role.replace('_', ' ')})`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // INDIAN STUDENT HANDLERS (DIRECT STRONG PASSWORD REGISTRATION, NO OTP)
  // ============================================================================

  const handleIndianSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const digits = stuPhone.replace(/\D/g, '');
    if (digits.length !== 10 || !stuPassword) {
      setAuthError('Enter your registered 10-digit Indian mobile number and password.');
      return;
    }
    setBusy(true);
    try {
      const res = await loginIndianStudent({
        countryCode: '+91',
        phoneNumber: digits,
        password: stuPassword,
      });
      completeSignIn(res.user, `Welcome back, ${res.user.displayName}!`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceRegStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!stuFullName.trim() || !stuGuardian.trim()) {
      setAuthError('Full name and parent/guardian name are required.');
      return;
    }
    const digits = stuPhone.replace(/\D/g, '');
    if (digits.length !== 10) {
      setAuthError('Enter a valid 10-digit Indian mobile number (+91).');
      return;
    }
    setRegStep(2);
  };

  const handleCompleteIndianRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const strength = evaluatePasswordStrength(stuPassword);
    if (!strength.valid) {
      setAuthError(
        'Password must be 8+ characters with uppercase, lowercase, a number, and a special character.'
      );
      return;
    }
    if (stuPassword !== stuConfirmPassword) {
      setAuthError('Password and Confirm Password do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await registerIndianStudent({
        fullName: stuFullName.trim(),
        countryCode: '+91',
        phoneNumber: stuPhone.replace(/\D/g, ''),
        email: stuEmail.trim() || undefined,
        guardianName: stuGuardian.trim(),
        classId: stuClass,
        subject: stuSubject,
        branchId: stuBranch,
        academicSession: stuSession,
        password: stuPassword,
        confirmPassword: stuConfirmPassword,
      });
      setCreatedStudentId(res.studentId);
      setCurrentUser({ ...res.user, authSource: 'eri_session' });
      setStudentCurriculum('cbse');
      setRegStep(3);
      showToast(`Registration completed! Student ID: ${res.studentId}`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // ADMIN-ASSISTED PASSWORD RECOVERY & ONE-TIME LINK HANDLERS
  // ============================================================================

  const handleSubmitRecoveryRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setRecoverySubmittedMsg(null);
    const cleanId = recoveryIdentifier.trim();
    if (cleanId.length < 3) {
      setAuthError('Enter your registered mobile number, email address, or Student ID.');
      return;
    }
    setBusy(true);
    try {
      const res = await requestPasswordResetApi({
        identifier: cleanId,
        countryCode: recoveryCountryCode,
        note: recoveryNote.trim() || undefined,
      });
      setRecoverySubmittedMsg(res.message);
      setRecoveryNote('');
      showToast('Password recovery request logged for administrator verification.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to submit recovery request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteTokenReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!resetTokenInput.trim()) {
      setAuthError('Paste your single-use approval token from the administrator link.');
      return;
    }
    const strength = evaluatePasswordStrength(tokenNewPassword);
    if (!strength.valid) {
      setAuthError(
        'New password must be 8+ characters with uppercase, lowercase, a number, and a special character.'
      );
      return;
    }
    if (tokenNewPassword !== tokenConfirmPassword) {
      setAuthError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await completePasswordResetApi({
        resetToken: resetTokenInput.trim(),
        newPassword: tokenNewPassword,
        confirmPassword: tokenConfirmPassword,
      });
      setTokenNewPassword('');
      setTokenConfirmPassword('');
      setResetTokenInput('');
      setShowTokenCompletePanel(false);
      window.location.hash = '#/login';
      if (res.role === 'teacher') setRoleTab('teacher');
      else setRoleTab('student');
      setInfoNotice(res.message);
      showToast(res.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to complete password setup.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // INTERNATIONAL STUDENT HANDLERS
  // ============================================================================

  const handleIntlSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!intlPassword) {
      setAuthError('Enter your password.');
      return;
    }
    setBusy(true);
    try {
      const res =
        intlSignInIdentifier === 'email'
          ? await loginInternationalStudent({ email: intlEmail.trim(), password: intlPassword })
          : await loginInternationalStudent({
              countryCode: intlCountryCode,
              phoneNumber: intlPhone.replace(/\D/g, ''),
              password: intlPassword,
            });
      completeSignIn(res.user, `Welcome to ERI Global Portal, ${res.user.displayName}!`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'International sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleIntlRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!intlFullName.trim()) {
      setAuthError('Enter your full name.');
      return;
    }
    const strength = evaluatePasswordStrength(intlPassword);
    if (!strength.valid) {
      setAuthError(
        'Password must be 8+ characters with uppercase, lowercase, a number, and a special character.'
      );
      return;
    }
    if (intlPassword !== intlConfirmPassword) {
      setAuthError('Password and Confirm Password do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await registerInternationalStudent({
        method: intlMethod,
        fullName: intlFullName.trim(),
        email: intlEmail.trim() || undefined,
        country: intlCountry,
        countryCode: intlCountryCode,
        phoneNumber: intlPhone.trim() ? intlPhone.replace(/\D/g, '') : undefined,
        classId: intlClass,
        subject: intlSubject,
        learningMode: intlLearningMode,
        password: intlPassword,
        confirmPassword: intlConfirmPassword,
      });
      completeSignIn({ ...res.user, authSource: 'eri_session' }, `International account created (${res.studentId}).`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'International registration failed.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // TEACHER & SUPER ADMIN HANDLERS
  // ============================================================================

  const handleTeacherPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!teacherIdentifier.trim() || !teacherPassword) {
      setAuthError('Enter your faculty email or mobile number and password.');
      return;
    }
    setBusy(true);
    try {
      const res = await loginTeacherWithPassword({
        identifier: teacherIdentifier.trim(),
        countryCode: teacherCountryCode,
        password: teacherPassword,
      });
      completeSignIn(res.user, `Signed in as ${res.user.displayName} (Faculty)`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid faculty credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const strength = evaluatePasswordStrength(adminPassword);
    if (!strength.valid) {
      setAuthError(
        'Admin password must be 8+ characters with uppercase, lowercase, a number, and a special character.'
      );
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setAuthError('Password and Confirm Password do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await setupSuperAdmin({
        countryCode: '+91',
        phoneNumber: adminPhone.replace(/\D/g, ''),
        fullName: adminFullName.trim() || 'ERI Super Administrator',
        password: adminPassword,
        confirmPassword: adminConfirmPassword,
      });
      setAdminStatus({ loaded: true, initialized: true, maskedMobile: '+91 ******5754' });
      completeSignIn(res.user, 'Super Admin account initialized and signed in.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Super Admin setup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminMobileLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = adminPhone.trim();
    if (!trimmed || !adminPassword) {
      setAuthError('Enter administrator mobile number or staff email and password.');
      return;
    }
    setBusy(true);
    try {
      const res = trimmed.includes('@')
        ? await loginAdminWithMobile({ identifier: trimmed, password: adminPassword })
        : await loginAdminWithMobile({
            countryCode: '+91',
            phoneNumber: trimmed.replace(/\D/g, ''),
            password: adminPassword,
          });
      const roleLabel = res.user.role === 'branch_manager' ? 'Branch Manager' : 'Super Admin';
      completeSignIn(res.user, `Signed in as ${res.user.displayName} (${roleLabel})`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid administrator credentials.');
    } finally {
      setBusy(false);
    }
  };

  const stuPwStrength = evaluatePasswordStrength(stuPassword);
  const intlPwStrength = evaluatePasswordStrength(intlPassword);
  const adminPwStrength = evaluatePasswordStrength(adminPassword);
  const tokenPwStrength = evaluatePasswordStrength(tokenNewPassword);

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-light-background overflow-x-hidden">

      {/* Left Brand Panel (Preserved verbatim with Human Heart Classroom Photograph) */}
      <div className="lg:col-span-5 bg-light-primary text-light-on-primary p-6 sm:p-10 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <SafeImage
              src={IMAGES.logo}
              alt="Education Revolution Institute Logo"
              className="w-11 h-11 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
              fallbackText="ERI"
            />
            <div>
              <p className="font-display text-lg leading-tight">Education Revolution Institute</p>
              <p className="font-label text-xs text-light-primary-container/80">
                Darbhanga &amp; Global Online Academy
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="inline-block px-3 py-1 rounded-full bg-light-on-primary/10 text-dark-primary font-label text-xs font-semibold">
              Unified Portal • 2026 Academic Session
            </span>
            <h1 className="font-display text-headline-lg sm:text-display-md leading-tight">
              6 Years of Excellence in Smart Education
            </h1>
            <p className="text-body-md text-light-primary-container/90">
              One unified platform connecting students, faculty, and institute administration across Sobhan, Allalpatti,
              and International Online batches.
            </p>
          </div>

          {/* Authentic Classroom Photograph Showcase */}
          <figure className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-[11px] font-semibold uppercase tracking-wider text-light-primary-container/90">
                Inside Education Revolution Institute
              </span>
              <span className="font-mono text-[10px] text-dark-primary/90">Sobhan • Darbhanga</span>
            </div>
            <div className="relative rounded-2xl overflow-hidden border border-light-on-primary/20 shadow-xl bg-[#0A1E38] aspect-[16/9] max-h-48 sm:max-h-56 lg:max-h-60 w-full">
              <SafeImage
                src={IMAGES.smartBoardHeart}
                alt="Instructor teaching Human Heart anatomy on an interactive smart board inside Education Revolution Institute classroom with seated students"
                className="w-full h-full object-cover object-center"
                fallbackText="ERI Smart Classroom"
              />
              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0F294A]/95 via-[#0F294A]/55 to-transparent pointer-events-none" />
              <figcaption className="absolute inset-x-0 bottom-0 px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="font-label text-xs font-semibold text-white tracking-wide">
                  Real Classrooms. Real Teachers. Real Learning.
                </span>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-white/15 backdrop-blur-xs font-mono text-[10px] text-light-primary-container shrink-0">
                  Smart Board Studio
                </span>
              </figcaption>
            </div>
          </figure>

          <div className="hidden md:block space-y-3 pt-1">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-dark-primary mt-0.5">cast_for_education</span>
              <div>
                <p className="font-title text-sm font-bold">Smart Digital Classrooms &amp; Live Whiteboard</p>
                <p className="text-xs text-light-primary-container/80">
                  Interactive 3D biology diagrams, atomic lab &amp; live physics simulations.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-dark-primary mt-0.5">fact_check</span>
              <div>
                <p className="font-title text-sm font-bold">Proctored CBT Exams &amp; Video Analytics</p>
                <p className="text-xs text-light-primary-container/80">
                  Strict timed MCQ + subjective testing with automated performance insights.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-dark-primary mt-0.5">science</span>
              <div>
                <p className="font-title text-sm font-bold">2D / 3D Virtual Science Laboratory</p>
                <p className="text-xs text-light-primary-container/80">
                  Hands-on Physics, Chemistry, and Biology models for Classes 4–12.
                </p>
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('home')}
          className="inline-flex items-center gap-2 min-h-[44px] text-xs font-label font-semibold text-light-primary-container hover:text-light-on-primary cursor-pointer w-fit"
        >
          <span className="material-symbols-outlined text-base">arrow_back</span>
          <span>Back to Public Homepage</span>
        </button>
      </div>

      {/* Right Auth Panel */}
      <div className="lg:col-span-7 flex items-center justify-center p-4 sm:p-8 lg:p-10">
        <div className="w-full max-w-lg bg-light-surface-container-lowest border border-light-outline-variant/70 rounded-2xl p-5 sm:p-7 shadow-sm space-y-5">
          <div>
            <h2 className="font-display text-headline-md text-light-primary">Sign In / Register to ERI Portal</h2>
            <p className="text-body-md text-light-on-surface-variant mt-1">{ROLE_INFO[roleTab].hint}</p>
          </div>

          {currentUser && (
            <div className="rounded-xl bg-success-container/50 border border-success/30 p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-on-success-container">
                  Signed in: {currentUser.displayName} ({currentUser.role})
                  {currentUser.studentId ? ` • ${currentUser.studentId}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="text-light-error font-semibold underline cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigate(getDefaultRouteForUser(currentUser))}
                className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label font-semibold cursor-pointer"
              >
                Continue to {currentUser.role.replace('_', ' ')} Workspace →
              </button>
            </div>
          )}

          {/* Role Guidance Switcher */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-light-surface-container">
            {(['student', 'teacher', 'admin'] as RoleTab[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => handleSwitchRole(r)}
                className={`min-h-[44px] rounded-md font-label text-xs font-semibold transition-colors cursor-pointer ${
                  roleTab === r
                    ? 'bg-light-primary text-light-on-primary shadow-xs'
                    : 'text-light-on-surface-variant hover:text-light-primary'
                }`}
              >
                {ROLE_INFO[r].label}
              </button>
            ))}
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-lg bg-light-error-container/70 border border-light-error/30 p-3 text-xs text-light-on-error-container"
            >
              {authError}
            </div>
          )}

          {infoNotice && (
            <div className="rounded-lg bg-light-primary-container/50 border border-light-secondary/30 p-3 text-xs text-light-primary">
              {infoNotice}
            </div>
          )}

          {showTokenCompletePanel && (
            <form
              onSubmit={handleCompleteTokenReset}
              className="rounded-xl bg-light-primary-container/30 border border-light-secondary/50 p-4 space-y-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-title text-sm font-bold text-light-primary">
                    Set New Account Password (Single-Use Approval Link)
                  </h3>
                  <p className="text-[11px] text-light-on-surface-variant">
                    Your password is hashed directly with Argon2id on the server; no administrator can view it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowTokenCompletePanel(false);
                    setResetTokenInput('');
                    window.location.hash = '#/login';
                  }}
                  className="text-light-outline hover:text-light-primary cursor-pointer"
                  aria-label="Close password setup panel"
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              </div>

              <div>
                <label className="block font-label font-semibold text-light-primary mb-1">
                  Single-Use Approval / Onboarding Token *
                </label>
                <input
                  type="text"
                  value={resetTokenInput}
                  onChange={(e) => setResetTokenInput(e.target.value)}
                  placeholder="Paste single-use token from admin link"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-light-outline-variant bg-light-surface font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-label font-semibold text-light-primary mb-1">
                  Choose Strong Password (8+ chars, upper, lower, digit &amp; symbol) *
                </label>
                <div className="relative">
                  <input
                    type={showTokenPassword ? 'text' : 'password'}
                    value={tokenNewPassword}
                    onChange={(e) => setTokenNewPassword(e.target.value)}
                    placeholder="Create strong password"
                    className="w-full min-h-[42px] px-3 pr-10 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTokenPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-light-outline cursor-pointer"
                    aria-label="Toggle new password visibility"
                  >
                    <span className="material-symbols-outlined text-base">
                      {showTokenPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
                <p className="text-[11px] text-light-on-surface-variant mt-1">
                  Strength: <strong>{tokenPwStrength.label}</strong>
                </p>
              </div>

              <div>
                <label className="block font-label font-semibold text-light-primary mb-1">Confirm Password *</label>
                <input
                  type="password"
                  value={tokenConfirmPassword}
                  onChange={(e) => setTokenConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[42px] rounded-lg bg-light-primary text-light-on-primary font-label font-bold hover:bg-light-secondary disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Saving Password...' : 'Save Strong Password & Complete Setup'}
              </button>
            </form>
          )}

          {/* ================================================================
              STUDENT TAB (INDIAN +91 DIRECT PASSWORD & INTERNATIONAL PORTAL)
              ================================================================ */}
          {roleTab === 'student' && (
            <div className="space-y-4">
              {/* Indian vs International Track Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg border border-light-outline-variant/60 bg-light-surface">
                <button
                  type="button"
                  onClick={() => {
                    setStudentTrack('indian');
                    setAuthError(null);
                    setInfoNotice(null);
                    setRecoverySubmittedMsg(null);
                  }}
                  className={`min-h-[40px] rounded-md font-label text-xs font-semibold cursor-pointer ${
                    studentTrack === 'indian'
                      ? 'bg-light-secondary text-light-on-secondary'
                      : 'text-light-on-surface-variant hover:text-light-primary'
                  }`}
                >
                  Indian Student (+91)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudentTrack('international');
                    setAuthError(null);
                    setInfoNotice(null);
                    setRecoverySubmittedMsg(null);
                  }}
                  className={`min-h-[40px] rounded-md font-label text-xs font-semibold cursor-pointer ${
                    studentTrack === 'international'
                      ? 'bg-light-secondary text-light-on-secondary'
                      : 'text-light-on-surface-variant hover:text-light-primary'
                  }`}
                >
                  International (Global)
                </button>
              </div>

              {/* Mode Switcher */}
              <div className="flex flex-wrap gap-2 text-xs">
                {(
                  [
                    { id: 'signin', label: 'Sign In' },
                    { id: 'register', label: 'New Registration' },
                    { id: 'forgot', label: 'Forgot Password' },
                  ] as { id: StudentMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setStudentMode(m.id);
                      setRegStep(1);
                      setAuthError(null);
                      setInfoNotice(null);
                      setRecoverySubmittedMsg(null);
                    }}
                    className={`px-3 min-h-[36px] rounded-full font-label font-semibold cursor-pointer ${
                      studentMode === m.id
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container text-light-on-surface-variant hover:text-light-primary'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* INDIAN STUDENT: SIGN IN */}
              {studentTrack === 'indian' && studentMode === 'signin' && (
                <div className="space-y-4">
                  <form onSubmit={handleIndianSignIn} className="space-y-3">
                    <div>
                      <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                        Indian Mobile Number
                      </label>
                      <div className="flex gap-2">
                        <span className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface-container flex items-center font-mono text-xs font-bold text-light-primary">
                          +91
                        </span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={stuPhone}
                          onChange={(e) => setStuPhone(e.target.value.replace(/\D/g, ''))}
                          placeholder="10-digit mobile number"
                          className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showStuPassword ? 'text' : 'password'}
                          value={stuPassword}
                          onChange={(e) => setStuPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowStuPassword((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline hover:text-light-primary cursor-pointer"
                          aria-label="Toggle password visibility"
                        >
                          <span className="material-symbols-outlined text-lg">
                            {showStuPassword ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-sm font-semibold hover:bg-light-secondary transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? 'Signing In...' : 'Sign In with Mobile & Password'}
                    </button>
                  </form>

                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-light-outline-variant/60" />
                    <span className="px-3 text-[11px] font-label text-light-outline uppercase">Or Google</span>
                    <div className="flex-grow border-t border-light-outline-variant/60" />
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGoogleLogin('cbse')}
                    className="w-full min-h-[44px] rounded-lg border border-light-outline-variant text-light-primary font-label text-xs font-semibold hover:bg-light-surface-container transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">verified_user</span>
                    <span>Continue with Google (CBSE / ICSE Student)</span>
                  </button>
                </div>
              )}

              {/* INDIAN STUDENT: 3-STEP DIRECT PASSWORD REGISTRATION WIZARD (NO OTP) */}
              {studentTrack === 'indian' && studentMode === 'register' && (
                <div className="space-y-4">
                  {/* Step Progress Strip */}
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    {[
                      { step: 1, label: '1. Details' },
                      { step: 2, label: '2. Password' },
                      { step: 3, label: '3. Complete' },
                    ].map((s) => (
                      <div
                        key={s.step}
                        className={`py-1.5 px-1 rounded-md font-label text-[11px] font-semibold ${
                          regStep === s.step
                            ? 'bg-light-primary text-light-on-primary'
                            : regStep > s.step
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-light-surface-container text-light-on-surface-variant'
                        }`}
                      >
                        {s.label}
                      </div>
                    ))}
                  </div>

                  {regStep === 1 && (
                    <form onSubmit={handleAdvanceRegStep1} className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-label font-semibold text-light-primary mb-1">
                            Student Full Name *
                          </label>
                          <input
                            type="text"
                            value={stuFullName}
                            onChange={(e) => setStuFullName(e.target.value)}
                            placeholder="e.g., Aarav Kumar"
                            className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                          />
                        </div>
                        <div>
                          <label className="block font-label font-semibold text-light-primary mb-1">
                            Guardian / Parent Name *
                          </label>
                          <input
                            type="text"
                            value={stuGuardian}
                            onChange={(e) => setStuGuardian(e.target.value)}
                            placeholder="e.g., Rajesh Kumar"
                            className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-label font-semibold text-light-primary mb-1">
                          Indian Mobile Number (+91) *
                        </label>
                        <div className="flex gap-2">
                          <span className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface-container flex items-center font-mono font-bold text-light-primary">
                            +91
                          </span>
                          <input
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            value={stuPhone}
                            onChange={(e) => setStuPhone(e.target.value.replace(/\D/g, ''))}
                            placeholder="10-digit mobile number"
                            className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-label font-semibold text-light-primary mb-1">
                          Optional Email (for notices)
                        </label>
                        <input
                          type="email"
                          value={stuEmail}
                          onChange={(e) => setStuEmail(e.target.value)}
                          placeholder="student@example.com"
                          className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-label font-semibold text-light-primary mb-1">Class *</label>
                          <select
                            value={stuClass}
                            onChange={(e) => setStuClass(e.target.value)}
                            className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-medium"
                          >
                            {[4, 5, 6, 7, 8, 9, 10, 11, 12].map((cls) => (
                              <option key={cls} value={`Class ${cls}`}>
                                Class {cls}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-label font-semibold text-light-primary mb-1">
                            Campus Branch *
                          </label>
                          <select
                            value={stuBranch}
                            onChange={(e) => setStuBranch(e.target.value as BranchId)}
                            className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-medium"
                          >
                            <option value="sobhan">Sobhan Branch (HQ)</option>
                            <option value="allalpatti">Allalpatti Branch</option>
                            <option value="online-global">Online Global</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-label font-semibold text-light-primary mb-1">
                            Subject / Course Track *
                          </label>
                          <select
                            value={stuSubject}
                            onChange={(e) => setStuSubject(e.target.value)}
                            className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-medium"
                          >
                            <option>Biology (Boards + NEET)</option>
                            <option>Foundation Science &amp; Mathematics</option>
                            <option>Physics, Chemistry &amp; Biology</option>
                            <option>Mathematics &amp; Science Olympiad</option>
                            <option>All Subjects (Classes 4–10)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-label font-semibold text-light-primary mb-1">
                            Academic Session
                          </label>
                          <select
                            value={stuSession}
                            onChange={(e) => setStuSession(e.target.value)}
                            className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-medium"
                          >
                            <option value="2026-27">2026–27 Session</option>
                            <option value="2025-26">2025–26 Session</option>
                          </select>
                        </div>
                      </div>

                      <button
                        type="submit"
                        className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary cursor-pointer"
                      >
                        Continue to Create Strong Password →
                      </button>
                    </form>
                  )}

                  {regStep === 2 && (
                    <form onSubmit={handleCompleteIndianRegistration} className="space-y-3 text-xs">
                      <div className="rounded-lg bg-light-surface-container-low border border-light-outline-variant/60 p-2.5 flex items-center justify-between gap-2">
                        <span className="font-semibold text-light-primary">
                          Scholar Mobile: <span className="font-mono">+91 {stuPhone}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setRegStep(1)}
                          className="text-light-secondary font-semibold hover:underline cursor-pointer"
                        >
                          Edit Details
                        </button>
                      </div>

                      <div>
                        <label className="block font-label font-semibold text-light-primary mb-1">
                          Create Password (8+ chars, upper, lower, digit &amp; symbol)
                        </label>
                        <div className="relative">
                          <input
                            type={showStuPassword ? 'text' : 'password'}
                            value={stuPassword}
                            onChange={(e) => setStuPassword(e.target.value)}
                            placeholder="Create strong password"
                            className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowStuPassword((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline cursor-pointer"
                            aria-label="Toggle password visibility"
                          >
                            <span className="material-symbols-outlined text-lg">
                              {showStuPassword ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px]">
                          <div className="flex gap-1 flex-1 max-w-40">
                            {[1, 2, 3, 4, 5].map((bar) => (
                              <span
                                key={bar}
                                className={`h-1.5 flex-1 rounded-full ${
                                  stuPwStrength.score >= bar
                                    ? stuPwStrength.valid
                                      ? 'bg-success'
                                      : 'bg-warning'
                                    : 'bg-light-surface-container'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="font-label font-semibold text-light-on-surface-variant">
                            {stuPwStrength.label}
                          </span>
                        </div>
                      </div>

                      <div>
                        <label className="block font-label font-semibold text-light-primary mb-1">
                          Confirm Password
                        </label>
                        <div className="relative">
                          <input
                            type={showStuConfirm ? 'text' : 'password'}
                            value={stuConfirmPassword}
                            onChange={(e) => setStuConfirmPassword(e.target.value)}
                            placeholder="Re-enter password"
                            className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowStuConfirm((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline cursor-pointer"
                            aria-label="Toggle confirm password visibility"
                          >
                            <span className="material-symbols-outlined text-lg">
                              {showStuConfirm ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                      </div>

                      <p className="text-[11px] text-light-on-surface-variant">
                        Your password is stored using Argon2id hashing. Neither administrators nor faculty can ever view
                        it.
                      </p>

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary disabled:opacity-60 cursor-pointer"
                      >
                        {busy ? 'Creating Student Account...' : 'Complete Registration'}
                      </button>
                    </form>
                  )}

                  {regStep === 3 && (
                    <div className="rounded-xl bg-success-container/40 border border-success/30 p-5 space-y-3 text-center">
                      <span className="material-symbols-outlined text-4xl text-success">verified</span>
                      <h3 className="font-display text-lg text-light-primary">Registration Complete!</h3>
                      <p className="text-xs text-light-on-surface">
                        Student ID: <strong className="font-mono text-light-primary">{createdStudentId}</strong> •
                        Session: <strong>{stuSession}</strong>
                      </p>
                      <p className="text-[11px] text-light-on-surface-variant">
                        Admission status is <strong>Pending Approval</strong>. ERI administrators have been notified and
                        will review your enrollment shortly.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (intendedRoute && currentUser && canAccessRoute(intendedRoute, currentUser).allowed) {
                            const dest = intendedRoute;
                            setIntendedRoute(null);
                            navigate(dest);
                          } else {
                            setIntendedRoute(null);
                            navigate('student');
                          }
                        }}
                        className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary cursor-pointer"
                      >
                        {intendedRoute ? 'Continue to Requested Resource →' : 'Enter Student Portal →'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* STUDENT ADMIN-ASSISTED PASSWORD RECOVERY (INDIAN & INTERNATIONAL) */}
              {studentMode === 'forgot' && (
                <div className="space-y-3 text-xs">
                  <div className="rounded-lg bg-light-surface-container-low border border-light-outline-variant/60 p-3 space-y-1">
                    <p className="font-semibold text-light-primary">Admin-Assisted Identity Verification</p>
                    <p className="text-[11px] text-light-on-surface-variant">
                      SMS, WhatsApp, and email OTP resets are disabled. Submit a recovery request below; once an ERI
                      administrator verifies your identity, they issue a one-time 30-minute link so you can choose a new
                      password privately.
                    </p>
                  </div>

                  {recoverySubmittedMsg && (
                    <div className="rounded-lg bg-success-container/50 border border-success/30 p-3 text-on-success-container font-medium">
                      {recoverySubmittedMsg}
                    </div>
                  )}

                  <form onSubmit={handleSubmitRecoveryRequest} className="space-y-3">
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">
                        Registered Mobile, Email, or Student ID *
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={recoveryCountryCode}
                          onChange={(e) => setRecoveryCountryCode(e.target.value)}
                          className="min-h-[44px] px-2 rounded-lg border border-light-outline-variant bg-light-surface-container font-mono font-bold text-xs"
                        >
                          <option value="+91">+91 (IN)</option>
                          {INTL_COUNTRIES.map((c) => (
                            <option key={c.name} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={recoveryIdentifier}
                          onChange={(e) => setRecoveryIdentifier(e.target.value)}
                          placeholder="Mobile digits, email, or ERI-2026-..."
                          className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">
                        Verification Note for Admin (Optional)
                      </label>
                      <input
                        type="text"
                        value={recoveryNote}
                        onChange={(e) => setRecoveryNote(e.target.value)}
                        placeholder="e.g., Guardian name or batch details to confirm identity"
                        className="w-full min-h-[42px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label font-bold hover:bg-light-secondary disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? 'Submitting Request...' : 'Request Admin Password Recovery'}
                    </button>
                  </form>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowTokenCompletePanel(true)}
                      className="text-light-secondary font-semibold hover:underline cursor-pointer"
                    >
                      Already received an Admin Approval Link / Token? Complete Reset →
                    </button>
                  </div>
                </div>
              )}

              {/* INTERNATIONAL STUDENT: SIGN IN */}
              {studentTrack === 'international' && studentMode === 'signin' && (
                <div className="space-y-4">
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setIntlSignInIdentifier('email')}
                      className={`px-3 min-h-[36px] rounded-md border font-semibold cursor-pointer ${
                        intlSignInIdentifier === 'email'
                          ? 'bg-light-primary-container border-light-secondary text-light-primary'
                          : 'border-light-outline-variant text-light-on-surface-variant'
                      }`}
                    >
                      Email Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => setIntlSignInIdentifier('mobile')}
                      className={`px-3 min-h-[36px] rounded-md border font-semibold cursor-pointer ${
                        intlSignInIdentifier === 'mobile'
                          ? 'bg-light-primary-container border-light-secondary text-light-primary'
                          : 'border-light-outline-variant text-light-on-surface-variant'
                      }`}
                    >
                      Country Code + Mobile
                    </button>
                  </div>

                  <form onSubmit={handleIntlSignIn} className="space-y-3">
                    {intlSignInIdentifier === 'email' ? (
                      <div>
                        <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                          Email / Gmail Address
                        </label>
                        <input
                          type="email"
                          value={intlEmail}
                          onChange={(e) => setIntlEmail(e.target.value)}
                          placeholder="scholar@example.com"
                          className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                          International Mobile
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={intlCountryCode}
                            onChange={(e) => setIntlCountryCode(e.target.value)}
                            className="min-h-[44px] px-2 rounded-lg border border-light-outline-variant bg-light-surface-container font-mono text-xs font-bold"
                          >
                            {INTL_COUNTRIES.map((c) => (
                              <option key={c.name} value={c.code}>
                                {c.code} ({c.name.split(' ')[0]})
                              </option>
                            ))}
                          </select>
                          <input
                            type="tel"
                            value={intlPhone}
                            onChange={(e) => setIntlPhone(e.target.value.replace(/\D/g, ''))}
                            placeholder="Mobile digits"
                            className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm font-mono"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showIntlPassword ? 'text' : 'password'}
                          value={intlPassword}
                          onChange={(e) => setIntlPassword(e.target.value)}
                          placeholder="Enter password"
                          className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowIntlPassword((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-lg">
                            {showIntlPassword ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-sm font-semibold hover:bg-light-secondary cursor-pointer"
                    >
                      {busy ? 'Signing In...' : 'Sign In to Global Portal'}
                    </button>
                  </form>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGoogleLogin('igcse')}
                    className="w-full min-h-[44px] px-4 rounded-lg bg-light-primary-container/50 text-light-primary font-label text-xs font-semibold hover:bg-light-primary-container transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">language</span>
                    <span>Continue with Google (Dubai, London, Singapore IGCSE / A-Level)</span>
                  </button>
                </div>
              )}

              {/* INTERNATIONAL STUDENT: OPTION A (EMAIL) & OPTION B (MOBILE + PASSWORD) REGISTER */}
              {studentTrack === 'international' && studentMode === 'register' && (
                <form onSubmit={handleIntlRegister} className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-light-surface-container">
                    <button
                      type="button"
                      onClick={() => setIntlMethod('email')}
                      className={`min-h-[36px] rounded-md font-label font-semibold cursor-pointer ${
                        intlMethod === 'email'
                          ? 'bg-light-primary text-light-on-primary'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      Option A: Email / Gmail
                    </button>
                    <button
                      type="button"
                      onClick={() => setIntlMethod('international_mobile')}
                      className={`min-h-[36px] rounded-md font-label font-semibold cursor-pointer ${
                        intlMethod === 'international_mobile'
                          ? 'bg-light-primary text-light-on-primary'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      Option B: Mobile + Password
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">Full Name *</label>
                      <input
                        type="text"
                        value={intlFullName}
                        onChange={(e) => setIntlFullName(e.target.value)}
                        placeholder="e.g., Zara Al-Mansoor"
                        className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">Country *</label>
                      <select
                        value={intlCountry}
                        onChange={(e) => {
                          const found = INTL_COUNTRIES.find((c) => c.name === e.target.value);
                          setIntlCountry(e.target.value);
                          if (found) setIntlCountryCode(found.code);
                        }}
                        className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-medium"
                      >
                        {INTL_COUNTRIES.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      {intlMethod === 'email' ? 'Gmail / Email Address *' : 'Optional Email Address'}
                    </label>
                    <input
                      type="email"
                      value={intlEmail}
                      onChange={(e) => setIntlEmail(e.target.value)}
                      placeholder="scholar@example.com"
                      className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                    />
                  </div>

                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      {intlMethod === 'international_mobile'
                        ? `International Mobile (${intlCountryCode}) *`
                        : `Optional Mobile (${intlCountryCode})`}
                    </label>
                    <div className="flex gap-2">
                      <span className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface-container flex items-center font-mono font-bold">
                        {intlCountryCode}
                      </span>
                      <input
                        type="tel"
                        value={intlPhone}
                        onChange={(e) => setIntlPhone(e.target.value.replace(/\D/g, ''))}
                        placeholder="Mobile digits"
                        className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">Course / Grade</label>
                      <select
                        value={intlClass}
                        onChange={(e) => setIntlClass(e.target.value)}
                        className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                      >
                        <option>IGCSE Grade 9</option>
                        <option>IGCSE Grade 10</option>
                        <option>Cambridge A-Level</option>
                        <option>CBSE Global (UAE / Gulf)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">Learning Mode</label>
                      <select
                        value={intlLearningMode}
                        onChange={(e) => setIntlLearningMode(e.target.value)}
                        className="w-full min-h-[44px] px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                      >
                        <option>Live Interactive Online</option>
                        <option>1-on-1 Global Mentorship</option>
                        <option>Recorded + Weekly Doubt Live</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">Subjects</label>
                    <input
                      type="text"
                      value={intlSubject}
                      onChange={(e) => setIntlSubject(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">Password</label>
                      <input
                        type={showIntlPassword ? 'text' : 'password'}
                        value={intlPassword}
                        onChange={(e) => setIntlPassword(e.target.value)}
                        placeholder="8+ strong password"
                        className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-label font-semibold text-light-primary mb-1">
                        Confirm Password
                      </label>
                      <input
                        type="password"
                        value={intlConfirmPassword}
                        onChange={(e) => setIntlConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-light-on-surface-variant">
                    Strength: <strong>{intlPwStrength.label}</strong> • Assigned default branch: Online Global
                  </p>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary cursor-pointer"
                  >
                    {busy ? 'Creating International Account...' : 'Create International Student Account'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* ================================================================
              TEACHER TAB (GOOGLE + EMAIL / MOBILE ARGON2ID PASSWORD)
              ================================================================ */}
          {roleTab === 'teacher' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTeacherMode('signin');
                      setAuthError(null);
                      setRecoverySubmittedMsg(null);
                    }}
                    className={`px-3 min-h-[34px] rounded-full font-label font-semibold cursor-pointer ${
                      teacherMode === 'signin'
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container text-light-on-surface-variant'
                    }`}
                  >
                    Faculty Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTeacherMode('forgot');
                      setAuthError(null);
                      setRecoverySubmittedMsg(null);
                    }}
                    className={`px-3 min-h-[34px] rounded-full font-label font-semibold cursor-pointer ${
                      teacherMode === 'forgot'
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container text-light-on-surface-variant'
                    }`}
                  >
                    Forgot / Onboarding Link
                  </button>
                </div>
              </div>

              {teacherMode === 'signin' ? (
                <>
                  <form onSubmit={handleTeacherPasswordLogin} className="space-y-3">
                    <div>
                      <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                        Faculty Email or Mobile Number
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={teacherCountryCode}
                          onChange={(e) => setTeacherCountryCode(e.target.value)}
                          className="min-h-[44px] px-2 rounded-lg border border-light-outline-variant bg-light-surface-container font-mono text-xs font-bold"
                          aria-label="Country code for mobile login"
                        >
                          <option value="+91">+91</option>
                          {INTL_COUNTRIES.map((c) => (
                            <option key={c.name} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={teacherIdentifier}
                          onChange={(e) => setTeacherIdentifier(e.target.value)}
                          placeholder="faculty@eri.edu.in or 10-digit mobile"
                          className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-label text-xs font-semibold text-light-primary mb-1">Password</label>
                      <div className="relative">
                        <input
                          type={showTeacherPassword ? 'text' : 'password'}
                          value={teacherPassword}
                          onChange={(e) => setTeacherPassword(e.target.value)}
                          placeholder="Enter faculty password"
                          className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowTeacherPassword((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-lg">
                            {showTeacherPassword ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary cursor-pointer"
                    >
                      {busy ? 'Authenticating Faculty...' : 'Sign In as Faculty'}
                    </button>
                  </form>

                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-light-outline-variant/60" />
                    <span className="px-3 text-[11px] font-label text-light-outline uppercase">Or Google</span>
                    <div className="flex-grow border-t border-light-outline-variant/60" />
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGoogleLogin('cbse')}
                    className="w-full min-h-[44px] rounded-lg border border-light-outline-variant text-light-primary font-label text-xs font-semibold hover:bg-light-surface-container transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-lg">verified_user</span>
                    <span>{busy ? 'Authenticating...' : 'Continue with Google (Teacher)'}</span>
                  </button>
                </>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="rounded-lg bg-light-surface-container-low border border-light-outline-variant/60 p-3 space-y-1">
                    <p className="font-semibold text-light-primary">Faculty Password Setup &amp; Admin Recovery</p>
                    <p className="text-[11px] text-light-on-surface-variant">
                      New teachers use their one-time administrator onboarding link to choose a password. If you forgot
                      an existing password, submit a verification request to Super Admin.
                    </p>
                  </div>

                  {recoverySubmittedMsg && (
                    <div className="rounded-lg bg-success-container/50 border border-success/30 p-3 text-on-success-container font-medium">
                      {recoverySubmittedMsg}
                    </div>
                  )}

                  <form onSubmit={handleSubmitRecoveryRequest} className="space-y-3">
                    <input
                      type="text"
                      value={recoveryIdentifier}
                      onChange={(e) => setRecoveryIdentifier(e.target.value)}
                      placeholder="Registered faculty email or mobile"
                      className="w-full min-h-[42px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                    />
                    <input
                      type="text"
                      value={recoveryNote}
                      onChange={(e) => setRecoveryNote(e.target.value)}
                      placeholder="Optional note (e.g., Campus branch & subject)"
                      className="w-full min-h-[40px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[42px] rounded-lg bg-light-primary text-light-on-primary font-label font-bold hover:bg-light-secondary cursor-pointer"
                    >
                      {busy ? 'Sending Request...' : 'Request Faculty Recovery Approval'}
                    </button>
                  </form>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowTokenCompletePanel(true)}
                      className="text-light-secondary font-semibold hover:underline cursor-pointer"
                    >
                      Have Onboarding / Approval Token? Set Password →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              ADMIN TAB (+91 7319785754 SUPER ADMIN + GOOGLE BOOTSTRAP)
              ================================================================ */}
          {roleTab === 'admin' && (
            <div className="space-y-4">
              <div className="rounded-lg bg-light-surface-container-low border border-light-outline-variant/60 p-3 text-xs flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-light-primary">
                    {adminStatus.initialized ? 'Super Admin Mobile Login' : 'Initial Super Admin Setup Required'}
                  </p>
                  <p className="text-[11px] text-light-on-surface-variant">
                    Authorized ID: <span className="font-mono font-bold">{adminStatus.maskedMobile}</span> • Public
                    admin signup disabled
                  </p>
                </div>
                {adminStatus.initialized && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminMode((m) => (m === 'signin' ? 'forgot' : 'signin'));
                      setAuthError(null);
                    }}
                    className="text-[11px] font-label font-semibold text-light-secondary hover:underline shrink-0 cursor-pointer"
                  >
                    {adminMode === 'signin' ? 'Recovery Policy' : 'Back to Sign In'}
                  </button>
                )}
              </div>

              {!adminStatus.initialized ? (
                <form onSubmit={handleAdminSetupSubmit} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      Authorized Super Admin Mobile (+91)
                    </label>
                    <div className="flex gap-2">
                      <span className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface-container flex items-center font-mono font-bold">
                        +91
                      </span>
                      <input
                        type="tel"
                        value={adminPhone}
                        onChange={(e) => setAdminPhone(e.target.value.replace(/\D/g, ''))}
                        className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface font-mono text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      Administrator Display Name
                    </label>
                    <input
                      type="text"
                      value={adminFullName}
                      onChange={(e) => setAdminFullName(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      Create Super Admin Password (8+ chars, upper, lower, digit &amp; symbol)
                    </label>
                    <div className="relative">
                      <input
                        type={showAdminPassword ? 'text' : 'password'}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="8+ chars (upper, lower, digit & symbol)"
                        className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-lg">
                          {showAdminPassword ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                    <p className="text-[11px] text-light-on-surface-variant mt-1">
                      Strength: <strong>{adminPwStrength.label}</strong>
                    </p>
                  </div>
                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      value={adminConfirmPassword}
                      onChange={(e) => setAdminConfirmPassword(e.target.value)}
                      placeholder="Confirm password"
                      className="w-full min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary cursor-pointer"
                  >
                    {busy ? 'Creating Secure Hash...' : 'Initialize Super Admin Account'}
                  </button>
                </form>
              ) : adminMode === 'signin' ? (
                <form onSubmit={handleAdminMobileLogin} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      Admin Mobile (+91) or Branch Manager Email
                    </label>
                    <div className="flex gap-2">
                      <span className="min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface-container flex items-center font-mono font-bold">
                        +91 / ID
                      </span>
                      <input
                        type="text"
                        value={adminPhone}
                        onChange={(e) => setAdminPhone(e.target.value)}
                        placeholder="7319785754 or manager@eri.edu.in"
                        className="flex-1 min-h-[44px] px-3 rounded-lg border border-light-outline-variant bg-light-surface font-mono text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-label font-semibold text-light-primary mb-1">
                      Administrator Password
                    </label>
                    <div className="relative">
                      <input
                        type={showAdminPassword ? 'text' : 'password'}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Enter administrator password"
                        className="w-full min-h-[44px] px-3 pr-11 rounded-lg border border-light-outline-variant bg-light-surface text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-light-outline cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-lg">
                          {showAdminPassword ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold hover:bg-light-secondary cursor-pointer"
                  >
                    {busy ? 'Verifying Admin Session...' : 'Sign In as Administrator'}
                  </button>
                </form>
              ) : (
                <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant/60 p-4 space-y-2.5 text-xs">
                  <p className="font-title font-bold text-light-primary">
                    Super Admin Security &amp; Recovery Policy
                  </p>
                  <p className="text-light-on-surface-variant leading-relaxed">
                    SMS/WhatsApp OTP recovery is permanently disabled to protect Super Admin access against SIM-swap and
                    interception attacks. If you need to rotate your Super Admin password while signed out, sign in via
                    the Bootstrap Google Admin button below (<span className="font-mono">educationrevolution90@gmail.com</span>) or
                    update from the signed-in Admin Dashboard.
                  </p>
                </div>
              )}

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-light-outline-variant/60" />
                <span className="px-3 text-[11px] font-label text-light-outline uppercase">
                  Or Bootstrap Google Admin
                </span>
                <div className="flex-grow border-t border-light-outline-variant/60" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin('cbse')}
                className="w-full min-h-[44px] rounded-lg border border-light-outline-variant text-light-primary font-label text-xs font-semibold hover:bg-light-surface-container flex items-center justify-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">admin_panel_settings</span>
                <span>Continue with Google (educationrevolution90@gmail.com)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
