import React, { useState } from 'react';
import { AdminLayout } from '../components/AdminLayout';
import { AdminIntegrationHealth } from '../components/AdminIntegrationHealth';
import { AdminNotificationCenter } from '../components/AdminNotificationCenter';
import { AdminPasswordRecoveryPanel } from '../components/AdminPasswordRecoveryPanel';
import { AdminSiteManager } from '../components/AdminSiteManager';
import { ChangePasswordCard } from '../components/ChangePasswordCard';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { AccessMode, FeatureKey } from '../types';
import { dispatchWhatsAppMessage } from '../services/apiService';

const FEATURE_CARDS: { key: FeatureKey; label: string; icon: string; desc: string }[] = [
  { key: 'notes', label: 'Study Notes & PDFs', icon: 'menu_book', desc: 'Chapter notes & diagram sheets' },
  { key: 'tests', label: 'Online CBT Test Series', icon: 'quiz', desc: 'Proctored timed assessments' },
  { key: 'live', label: 'Live Interactive Classes', icon: 'cast_for_education', desc: 'Smart whiteboard broadcasts' },
  { key: 'labs', label: '2D/3D Science Labs', icon: 'science', desc: 'Physics, Chem & Bio models' },
  { key: 'videos', label: 'Recorded Video Lectures', icon: 'play_circle', desc: 'HD revision library' },
  { key: 'recordings', label: 'Class Archive & Doubt Replay', icon: 'video_library', desc: 'Past classroom recordings' },
];

const GRANULAR_STUDENTS = [
  { key: 'riya', label: 'Riya Verma • Class 10 (Allalpatti)', status: 'New Fee Request' },
  { key: 'zara', label: 'Zara Al-Mansoor • IGCSE 10 (Dubai)', status: 'Global Active' },
  { key: 'kabir', label: 'Kabir Singh • Class 12 Bio-A (Sobhan)', status: 'Trial Access' },
];

export const AdminDashboard: React.FC = () => {
  const {
    navigate,
    featureAccess,
    setFeatureAccessMode,
    studentOverrides,
    setStudentFeatureOverride,
    pricingTiers,
    updatePricingTier,
    students,
    campaigns,
    addCampaign,
    publicEnquiries,
    adminNotificationCounts,
    integrationStatus,
    seedDatabase,
    showToast,
  } = useApp();
  const [seeding, setSeeding] = useState(false);
  const [waBusy, setWaBusy] = useState(false);

  // Granular student override state
  const [selectedStudentKey, setSelectedStudentKey] = useState('riya');

  // Pricing editor state
  const [selectedTierKey, setSelectedTierKey] = useState('11-12');
  const activeTier = pricingTiers[selectedTierKey];
  const [draftPrices, setDraftPrices] = useState(activeTier);

  const handleSelectTier = (tierKey: string) => {
    setSelectedTierKey(tierKey);
    setDraftPrices(pricingTiers[tierKey]);
  };

  // Bulk WhatsApp Messaging state
  const [waGroups, setWaGroups] = useState<Record<string, { label: string; count: number; checked: boolean }>>({
    allStudents: { label: 'All Active Students (Both Branches)', count: 1284, checked: true },
    feePending: { label: 'Fee Pending Parents', count: 114, checked: false },
    class12: { label: 'Class 12 Bio Wing', count: 310, checked: false },
    igcse: { label: 'International IGCSE Batch', count: 86, checked: false },
  });
  const [waMessage, setWaMessage] = useState(
    'Dear Parent, Classes 4–12 CBSE & IGCSE weekly progress report and Biology 3D Lab revision links are now live on the ERI Student Portal.'
  );

  // Campaign scheduler state
  const [campTitle, setCampTitle] = useState('Pre-Board Parent Orientation');
  const [campDate, setCampDate] = useState('25 Nov 2026 • 05:00 PM');
  const [campGroup, setCampGroup] = useState('Class 10 & 12 Parents (620)');

  // Branding Poster state
  const [posterHeadline, setPosterHeadline] = useState('ADMISSIONS OPEN 2026–27');
  const [posterOffer, setPosterOffer] = useState('Classes 4–12 CBSE & IGCSE • Free 3D Science Lab Access');

  const totalRecipients = Object.values(waGroups).reduce((acc, g) => acc + (g.checked ? g.count : 0), 0);

  const toggleGroup = (k: string) => {
    setWaGroups((prev) => ({
      ...prev,
      [k]: { ...prev[k], checked: !prev[k].checked },
    }));
  };

  const applyTemplate = (tpl: 'fee' | 'exam' | 'admission') => {
    if (tpl === 'fee') {
      setWaMessage(
        'Reminder from Education Revolution Institute: Monthly tuition fee for November 2026 is due. Pay online or at Sobhan/Allalpatti counter for instant receipt.'
      );
    } else if (tpl === 'exam') {
      setWaMessage(
        'ERI CBT Alert: Proctored Weekly Science & Biology Online Test opens Saturday 10:00 AM. Ensure webcam access is enabled.'
      );
    } else {
      setWaMessage(
        '6 Years of Academic Excellence! New Foundation & Biology batches starting Monday at Sobhan Deeh Tola & Allalpatti campuses.'
      );
    }
  };

  return (
    <AdminLayout title="Executive Institute Dashboard" subtitle="Sobhan (Headquarters) • Allalpatti • Global Online">
      {/* Live Integration & Firestore Sync Toolbar */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-label font-semibold">
          <span className="px-2.5 py-1 rounded-full bg-light-primary-container text-light-on-primary-container">
            Firestore Live Sync
          </span>
          <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container">
            Auth Security: Argon2id • Zero OTP
          </span>
          <span
            className={`px-2.5 py-1 rounded-full ${
              integrationStatus?.emailNotificationsConfigured
                ? 'bg-success-container text-on-success-container'
                : 'bg-warning-container text-on-warning-container'
            }`}
          >
            Email Alerts: {integrationStatus?.emailNotificationsConfigured ? 'Resend Ready' : 'Key Pending'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-full ${
              integrationStatus?.geminiConfigured
                ? 'bg-success-container text-on-success-container'
                : 'bg-warning-container text-on-warning-container'
            }`}
          >
            Gemini AI: {integrationStatus?.geminiConfigured ? 'Ready' : 'Key Required'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-full ${
              integrationStatus?.razorpayConfigured
                ? 'bg-success-container text-on-success-container'
                : 'bg-light-surface-container text-light-on-surface-variant'
            }`}
          >
            Razorpay: {integrationStatus?.razorpayConfigured ? 'Enabled & Ready' : 'Disabled (Optional)'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-full ${
              integrationStatus?.livekitConfigured
                ? 'bg-success-container text-on-success-container'
                : 'bg-warning-container text-on-warning-container'
            }`}
          >
            LiveKit: {integrationStatus?.livekitConfigured ? 'WebRTC Ready' : 'Secrets Pending'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-full ${
              integrationStatus?.whatsappConfigured
                ? 'bg-success-container text-on-success-container'
                : 'bg-warning-container text-on-warning-container'
            }`}
          >
            WhatsApp Cloud: {integrationStatus?.whatsappConfigured ? 'Configured' : 'Secrets Pending'}
          </span>
        </div>
        <button
          type="button"
          disabled={seeding}
          onClick={async () => {
            setSeeding(true);
            try {
              await seedDatabase();
            } finally {
              setSeeding(false);
            }
          }}
          className="px-3.5 min-h-[40px] rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary disabled:opacity-60 cursor-pointer"
        >
          {seeding ? 'Syncing Catalog...' : 'Sync Baseline Catalog to Firestore'}
        </button>
      </section>

      {/* 4 Executive KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
          <p className="font-label text-xs text-light-on-surface-variant">Total Enrolled Scholars</p>
          <p className="font-display text-2xl text-light-primary tabular-nums mt-1">{students.length} Live / 1,284</p>
          <span className="text-[11px] text-success font-semibold">Directory &amp; Admissions Synced</span>
        </div>
        <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
          <p className="font-label text-xs text-light-on-surface-variant">Unread Admin Alerts</p>
          <p className="font-display text-2xl text-light-error tabular-nums mt-1">
            {adminNotificationCounts.unreadCount} Unread
          </p>
          <span className="text-[11px] text-light-secondary font-semibold">
            {adminNotificationCounts.newRegistrationsCount} New Registrations
          </span>
        </div>
        <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
          <p className="font-label text-xs text-light-on-surface-variant">Pending Approvals</p>
          <p className="font-display text-2xl text-light-primary tabular-nums mt-1">
            {adminNotificationCounts.pendingApprovalsCount}
          </p>
          <span className="text-[11px] text-success font-semibold">Enquiries + Registrations Queue</span>
        </div>
        <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
          <p className="font-label text-xs text-light-on-surface-variant">New Admission Enquiries</p>
          <p className="font-display text-xl text-light-primary tabular-nums mt-1">
            {adminNotificationCounts.newEnquiriesCount + publicEnquiries.length} Tracked
          </p>
          <span className="text-[11px] text-light-on-surface-variant">Sobhan • Allalpatti • Global</span>
        </div>
      </section>

      {/* Admin Notification Center (Module 5) */}
      <AdminNotificationCenter />

      {/* Admin-Assisted Password Recovery & Teacher Access Control */}
      <AdminPasswordRecoveryPanel />

      {/* Super Admin Self-Service Password Management */}
      <ChangePasswordCard />

      {/* Admin-Only Integration Health & Provider Diagnostics */}
      <AdminIntegrationHealth />

      {/* Public Website & Branch Configuration CMS */}
      <AdminSiteManager />

      {/* Revenue Chart + Branch Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-base font-bold text-light-primary">
              Monthly Revenue &amp; Enrollment Trend (Jun–Nov 2026)
            </h2>
            <span className="font-mono text-xs text-light-secondary font-semibold">+18.4% YoY</span>
          </div>
          <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4">
            {[
              { m: 'Jun', pct: 62, val: '₹4.8L' },
              { m: 'Jul', pct: 70, val: '₹5.2L' },
              { m: 'Aug', pct: 78, val: '₹5.6L' },
              { m: 'Sep', pct: 84, val: '₹5.9L' },
              { m: 'Oct', pct: 91, val: '₹6.2L' },
              { m: 'Nov', pct: 96, val: '₹6.4L' },
            ].map((bar) => (
              <div key={bar.m} className="flex flex-col items-center gap-1.5 h-full justify-end">
                <span className="font-mono text-[10px] text-light-on-surface-variant">{bar.val}</span>
                <div className="w-full bg-light-primary-container/50 rounded-t-md h-32 flex items-end overflow-hidden">
                  <div
                    className="w-full bg-light-primary rounded-t-md transition-all"
                    style={{ height: `${bar.pct}%` }}
                  />
                </div>
                <span className="font-label text-xs font-semibold text-light-primary">{bar.m}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
          <h2 className="font-title text-base font-bold text-light-primary">Branch Capacity &amp; Fee Collection</h2>
          <div className="space-y-4">
            {[
              { branch: 'Sobhan Branch (Deeh Tola)', pct: 54, scholars: '693 Scholars', fee: '₹3,48,000' },
              { branch: 'Allalpatti Branch', pct: 46, scholars: '591 Scholars', fee: '₹2,94,500' },
              { branch: 'Global Online IGCSE Wing', pct: 28, scholars: '86 Scholars', fee: '₹5,59,000' },
            ].map((b) => (
              <div key={b.branch} className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-light-primary">{b.branch}</span>
                  <span className="font-mono text-light-secondary">{b.fee}</span>
                </div>
                <div className="h-2.5 rounded-full bg-light-surface-container overflow-hidden">
                  <div className="h-full bg-light-secondary rounded-full" style={{ width: `${b.pct}%` }} />
                </div>
                <p className="text-[11px] text-light-on-surface-variant">{b.scholars}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Admissions + Upcoming Live Classes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-base font-bold text-light-primary">Recent Admissions &amp; Fee Payments</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate('admin-students')}
                className="text-xs font-label font-semibold text-light-secondary hover:underline cursor-pointer"
              >
                All Students →
              </button>
              <button
                type="button"
                onClick={() => navigate('admin-fees')}
                className="text-xs font-label font-semibold text-light-primary hover:underline cursor-pointer"
              >
                Fee Ledger →
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant">
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Class / Batch</th>
                  <th className="py-2 pr-3">Branch</th>
                  <th className="py-2 pr-3">Fee</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/40">
                {students.slice(0, 5).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3 font-bold text-light-primary">{s.name}</td>
                    <td className="py-2.5 pr-3">
                      {s.classLevel} • {s.batch}
                    </td>
                    <td className="py-2.5 pr-3 text-light-on-surface-variant">{s.branch}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">₹{s.feeAmount.toLocaleString('en-IN')}</td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full font-label text-[10px] font-semibold ${
                          s.feeStatus === 'Paid'
                            ? 'bg-success-container text-on-success-container'
                            : s.feeStatus === 'Partial'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-light-error-container text-light-on-error-container'
                        }`}
                      >
                        {s.feeStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-4 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-base font-bold text-light-primary">Upcoming Live Classes &amp; Enquiries</h2>
            <button
              type="button"
              onClick={() => navigate('classroom')}
              className="text-xs font-label font-semibold text-light-secondary hover:underline cursor-pointer"
            >
              Open Studio
            </button>
          </div>
          <div className="space-y-2.5 text-xs">
            {[
              { title: 'Class 12 Bio-A: Human Heart', faculty: 'Dr. Rajeshwar Mishra', time: '04:00 PM IST' },
              { title: 'Class 10 Math: Trigonometry', faculty: 'Yusuf sir', time: '05:30 PM IST' },
              { title: 'IGCSE 10 Chem: Bonding', faculty: 'Prof. Vivek Narayan', time: '07:00 PM IST' },
            ].map((c) => (
              <div key={c.title} className="p-3 rounded-lg bg-light-surface-container-low flex justify-between gap-2">
                <div>
                  <p className="font-bold text-light-primary">{c.title}</p>
                  <p className="text-light-on-surface-variant">{c.faculty}</p>
                </div>
                <span className="font-mono font-semibold text-light-secondary shrink-0">{c.time}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-light-outline-variant/50 space-y-2">
            <p className="font-label text-[11px] font-bold text-light-primary uppercase tracking-wider">
              Live Public Enquiries ({publicEnquiries.length})
            </p>
            {publicEnquiries.length === 0 ? (
              <p className="text-[11px] text-light-on-surface-variant">
                Submissions from the public admission form appear here automatically.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto text-[11px]">
                {publicEnquiries.slice(0, 5).map((enq) => (
                  <div key={enq.id} className="p-2 rounded bg-light-surface-container-low flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-light-primary">{enq.studentName}</p>
                      <p className="text-light-on-surface-variant">
                        {enq.program} • {enq.branchName}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] font-semibold text-light-secondary shrink-0">
                      {enq.phone}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Feature Access Control (Paid vs Free) + Live Visibility Preview */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-base font-bold text-light-primary">
              Global Feature Access Control (Paid vs. Free)
            </h2>
            <p className="text-xs text-light-on-surface-variant">
              Toggles sync live with the Student Portal &amp; International Portal visibility badges.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('student')}
            className="px-3.5 py-1.5 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold cursor-pointer"
          >
            Verify in Student Portal →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURE_CARDS.map((card) => {
            const mode = featureAccess[card.key];
            return (
              <div
                key={card.key}
                className="rounded-xl border border-light-outline-variant/70 p-4 flex flex-col justify-between gap-3 bg-light-surface"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="material-symbols-outlined text-xl text-light-secondary">{card.icon}</span>
                    <div>
                      <p className="font-title text-sm font-bold text-light-primary">{card.label}</p>
                      <p className="text-[11px] text-light-on-surface-variant">{card.desc}</p>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1 bg-light-surface-container p-1 rounded-lg">
                  {(['free', 'paid', 'locked'] as AccessMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setFeatureAccessMode(card.key, m);
                        showToast(`${card.label} set to ${m.toUpperCase()} in Firestore.`);
                      }}
                      className={`py-1 rounded font-label text-[11px] font-semibold uppercase cursor-pointer ${
                        mode === m
                          ? m === 'free'
                            ? 'bg-success text-on-success'
                            : m === 'locked'
                            ? 'bg-light-error text-light-on-error'
                            : 'bg-light-tertiary text-light-on-tertiary'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Student Portal Visibility Preview Strip */}
        <div className="rounded-lg bg-light-surface-container-low border border-light-outline-variant/50 p-3.5 flex flex-wrap items-center gap-3">
          <span className="font-label text-xs font-bold text-light-primary">Student Portal Visibility Preview:</span>
          {FEATURE_CARDS.map((c) => {
            const m = featureAccess[c.key];
            return (
              <span
                key={c.key}
                className={`px-2.5 py-1 rounded-full font-label text-[11px] font-semibold ${
                  m === 'free'
                    ? 'bg-success-container text-on-success-container'
                    : m === 'locked'
                    ? 'bg-light-error-container text-light-on-error-container'
                    : 'bg-light-tertiary-container text-light-on-tertiary-container'
                }`}
              >
                {c.label.split(' ')[0]}: {m === 'free' ? 'Free' : m === 'locked' ? 'Locked' : 'Paid / Pro'}
              </span>
            );
          })}
        </div>
      </section>

      {/* Granular Student Access Control & Pricing Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
          <div>
            <h2 className="font-title text-base font-bold text-light-primary">
              Enrollment Notification Center &amp; Granular Access
            </h2>
            <p className="text-xs text-light-on-surface-variant">
              Grant individual scholarships or override Paid/Free permissions per scholar.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {GRANULAR_STUDENTS.map((stu) => (
              <button
                key={stu.key}
                type="button"
                onClick={() => setSelectedStudentKey(stu.key)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  selectedStudentKey === stu.key
                    ? 'bg-light-primary text-light-on-primary border-light-primary'
                    : 'bg-light-surface border-light-outline-variant text-light-primary'
                }`}
              >
                {stu.label.split('•')[0].trim()}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {FEATURE_CARDS.map((card) => {
              const cur = studentOverrides[selectedStudentKey]?.[card.key] || 'paid';
              return (
                <div
                  key={card.key}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-light-surface-container-low text-xs"
                >
                  <span className="font-semibold text-light-primary">{card.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next: AccessMode = cur === 'free' ? 'paid' : 'free';
                      setStudentFeatureOverride(selectedStudentKey, card.key, next);
                      showToast(`Updated ${card.label} for ${selectedStudentKey.toUpperCase()} to ${next.toUpperCase()}.`);
                    }}
                    className={`px-3 py-1 rounded font-label font-semibold uppercase cursor-pointer ${
                      cur === 'free'
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-light-tertiary-container text-light-on-tertiary-container'
                    }`}
                  >
                    {cur}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-title text-base font-bold text-light-primary">
                Pricing Management (Per Class &amp; Resource)
              </h2>
              <p className="text-xs text-light-on-surface-variant">Configure monthly &amp; pack pricing tiers.</p>
            </div>
            <select
              value={selectedTierKey}
              onChange={(e) => handleSelectTier(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              {Object.entries(pricingTiers).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            {[
              { field: 'testPrice' as const, label: 'Online Test Series (₹)' },
              { field: 'notesPrice' as const, label: 'Notes & PDF Pack (₹)' },
              { field: 'videoPrice' as const, label: 'Video Lectures (₹)' },
              { field: 'coursePrice' as const, label: 'Full Monthly Tuition (₹)' },
            ].map((item) => (
              <div key={item.field}>
                <label className="block font-semibold text-light-primary mb-1">{item.label}</label>
                <input
                  type="number"
                  value={draftPrices[item.field]}
                  onChange={(e) =>
                    setDraftPrices((prev) => ({ ...prev, [item.field]: Number(e.target.value) || 0 }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface font-mono"
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              updatePricingTier(selectedTierKey, draftPrices);
              showToast(`Saved pricing configuration for ${draftPrices.label}.`);
            }}
            className="w-full py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary cursor-pointer"
          >
            Save Pricing Tier
          </button>
        </section>
      </div>

      {/* Bulk WhatsApp Messaging + Campaign Scheduler + Poster Preview */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-base font-bold text-light-primary">
              Bulk WhatsApp Messaging &amp; Marketing Studio
            </h2>
            <p className="text-xs text-light-on-surface-variant">
              Broadcast fee reminders, CBT alerts, and admission posters to parents across Sobhan, Allalpatti &amp;
              Global batches.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-mono text-xs font-bold tabular-nums">
            Selected Recipients: {totalRecipients.toLocaleString('en-IN')}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Broadcast Composer */}
          <div className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {Object.entries(waGroups).map(([key, g]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-light-outline-variant/60 bg-light-surface cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input type="checkbox" checked={g.checked} onChange={() => toggleGroup(key)} />
                    <span>{g.label}</span>
                  </span>
                  <span className="font-mono text-light-secondary">{g.count}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => applyTemplate('fee')}
                className="px-2.5 py-1 rounded bg-light-surface-container text-xs font-semibold cursor-pointer"
              >
                Fee Due Template
              </button>
              <button
                type="button"
                onClick={() => applyTemplate('exam')}
                className="px-2.5 py-1 rounded bg-light-surface-container text-xs font-semibold cursor-pointer"
              >
                CBT Exam Alert
              </button>
              <button
                type="button"
                onClick={() => applyTemplate('admission')}
                className="px-2.5 py-1 rounded bg-light-surface-container text-xs font-semibold cursor-pointer"
              >
                Admission Drive
              </button>
            </div>

            <textarea
              rows={4}
              value={waMessage}
              onChange={(e) => setWaMessage(e.target.value)}
              className="w-full p-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
            />

            <button
              type="button"
              disabled={waBusy}
              onClick={async () => {
                setWaBusy(true);
                try {
                  const firstPhone = students[0]?.phone || '+919835244120';
                  await dispatchWhatsAppMessage({ toPhone: firstPhone, message: waMessage });
                  showToast('Dispatched via Official WhatsApp Business Cloud API.');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'WhatsApp dispatch failed.');
                } finally {
                  setWaBusy(false);
                }
              }}
              className="w-full py-2.5 rounded-lg bg-success text-on-success font-label text-xs font-bold hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              {waBusy
                ? 'Sending via Meta Cloud API...'
                : `Send WhatsApp Broadcast (${totalRecipients.toLocaleString('en-IN')} Recipients)`}
            </button>
          </div>

          {/* Scheduler + Branded Poster Generator */}
          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-light-outline-variant/60 p-4 space-y-3 bg-light-surface">
              <h3 className="font-title text-sm font-bold text-light-primary">Automated Campaign Scheduler</h3>
              <input
                type="text"
                value={campTitle}
                onChange={(e) => setCampTitle(e.target.value)}
                placeholder="Campaign title"
                className="w-full h-9 px-2.5 rounded border border-light-outline-variant text-xs bg-light-surface-container-lowest"
              />
              <input
                type="text"
                value={campDate}
                onChange={(e) => setCampDate(e.target.value)}
                placeholder="Date & time"
                className="w-full h-9 px-2.5 rounded border border-light-outline-variant text-xs bg-light-surface-container-lowest"
              />
              <button
                type="button"
                onClick={() => {
                  addCampaign({
                    title: campTitle,
                    scheduleLabel: campDate,
                    targetGroup: campGroup,
                    status: 'Scheduled',
                  });
                  showToast(`Scheduled campaign "${campTitle}".`);
                }}
                className="w-full py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold cursor-pointer"
              >
                Schedule Campaign
              </button>
              <div className="space-y-1.5 pt-1 max-h-32 overflow-y-auto">
                {campaigns.map((c) => (
                  <div key={c.id} className="p-2 rounded bg-light-surface-container-lowest border border-light-outline-variant/40 text-[11px]">
                    <p className="font-bold text-light-primary">{c.title}</p>
                    <p className="text-light-on-surface-variant">{c.scheduleLabel}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-light-outline-variant/60 p-4 space-y-3 bg-light-surface">
              <h3 className="font-title text-sm font-bold text-light-primary">Automated WhatsApp Poster</h3>
              <input
                type="text"
                value={posterHeadline}
                onChange={(e) => setPosterHeadline(e.target.value)}
                className="w-full h-8 px-2 rounded border border-light-outline-variant text-xs bg-light-surface-container-lowest"
              />
              <input
                type="text"
                value={posterOffer}
                onChange={(e) => setPosterOffer(e.target.value)}
                className="w-full h-8 px-2 rounded border border-light-outline-variant text-xs bg-light-surface-container-lowest"
              />
              <div className="rounded-lg bg-light-primary text-light-on-primary p-3.5 space-y-2 text-center">
                <SafeImage
                  src={IMAGES.logo}
                  alt="Education Revolution Institute Logo"
                  className="w-10 h-10 rounded-md object-contain bg-light-surface-container-lowest p-0.5 mx-auto"
                  fallbackText="ERI"
                />
                <p className="font-display text-sm text-dark-primary">{posterHeadline}</p>
                <p className="text-[11px] text-light-primary-container">{posterOffer}</p>
                <p className="font-mono text-[10px] text-light-primary-container/80">
                  Sobhan &amp; Allalpatti • Darbhanga
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </AdminLayout>
  );
};
