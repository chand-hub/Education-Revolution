import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { ChangePasswordCard } from '../components/ChangePasswordCard';
import { FeatureKey, TimezoneCode } from '../types';
import { resolveFeatureAccess } from '../services/accessService';

const TZ_SCHEDULE: Record<TimezoneCode, { slot1: string; slot2: string; slot3: string }> = {
  GST: { slot1: '05:30 PM GST', slot2: '07:00 PM GST', slot3: '08:30 PM GST' },
  GMT: { slot1: '01:30 PM GMT', slot2: '03:00 PM GMT', slot3: '04:30 PM GMT' },
  SGT: { slot1: '09:30 PM SGT', slot2: '11:00 PM SGT', slot3: '12:30 AM SGT' },
  EST: { slot1: '08:30 AM EST', slot2: '10:00 AM EST', slot3: '11:30 AM EST' },
};

export const StudentPortal: React.FC = () => {
  const {
    navigate,
    currentUser,
    signOut,
    studentCurriculum,
    setStudentCurriculum,
    timezone,
    setTimezone,
    featureAccess,
    studentOverrides,
    accessGrants,
    assignments,
    announcements,
    showToast,
  } = useApp();

  const [showNotifications, setShowNotifications] = useState(false);
  const [showAssignmentsModal, setShowAssignmentsModal] = useState(false);

  const isIGCSE = studentCurriculum === 'igcse';
  const studentName = currentUser?.displayName || (isIGCSE ? 'International Scholar' : 'Standard Scholar');
  const branchLabel =
    currentUser?.branchId === 'allalpatti'
      ? 'Allalpatti Branch'
      : currentUser?.branchId === 'online-global'
      ? 'Global Online'
      : 'Sobhan Branch';
  const classLabel =
    currentUser?.curriculum === 'igcse'
      ? 'IGCSE Grade 10'
      : currentUser?.curriculum === 'a_level'
      ? 'Cambridge A-Level'
      : currentUser?.curriculum === 'icse'
      ? 'ICSE Class 10'
      : 'Class 12';
  const studentMeta = isIGCSE
    ? `${classLabel} • ${branchLabel} (${timezone})`
    : `${classLabel} • ${currentUser?.batchId || 'Bio-A'} • ${branchLabel}`;

  const getAccess = (key: FeatureKey) => {
    const resolved = resolveFeatureAccess({
      featureKey: key,
      globalConfig: featureAccess,
      studentOverrides: studentOverrides.riya,
      grants: accessGrants,
      user: currentUser,
    });
    return { text: resolved.badgeText, cls: resolved.badgeClass, allowed: resolved.allowed };
  };

  return (
    <div className="min-h-screen bg-light-surface-container-low flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-light-surface border-x border-light-outline-variant/50 pb-24 flex flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 bg-light-primary text-light-on-primary px-4 py-3.5 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <SafeImage
              src={IMAGES.studentAvatar}
              alt={studentName}
              className="w-10 h-10 rounded-full object-cover border border-light-primary-container shrink-0"
              fallbackText={isIGCSE ? 'ZA' : 'AK'}
            />
            <div>
              <p className="font-title text-sm font-bold leading-tight">{studentName}</p>
              <p className="text-[11px] text-light-primary-container/90">{studentMeta}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowNotifications((v) => !v)}
              className="w-9 h-9 rounded-lg bg-light-on-primary/10 hover:bg-light-on-primary/20 flex items-center justify-center relative cursor-pointer"
              aria-label="Toggle announcements"
            >
              <span className="material-symbols-outlined text-lg">notifications</span>
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-error-container" />
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-9 h-9 rounded-lg bg-light-on-primary/10 hover:bg-light-on-primary/20 flex items-center justify-center cursor-pointer"
              title="Sign out"
            >
              <span className="material-symbols-outlined text-lg">logout</span>
            </button>
          </div>
        </header>

        {showNotifications && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-light-primary-container/50 border border-light-secondary/30 text-xs space-y-2">
            <div className="flex items-center justify-between font-semibold text-light-primary">
              <span>Latest Notice ({announcements.length})</span>
              <button type="button" onClick={() => setShowNotifications(false)} className="underline cursor-pointer">
                Close
              </button>
            </div>
            <p className="text-light-on-surface">{announcements[0]?.title}</p>
          </div>
        )}

        <main className="p-4 space-y-5">
          {/* Verified Scholar Identity Card */}
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <p className="font-mono font-bold text-light-primary truncate">
                {currentUser?.studentId || 'ERI-2026-SCHOLAR'} • {currentUser?.academicSession || '2026-27'}
              </p>
              <p className="text-[11px] text-light-on-surface-variant truncate">
                {currentUser?.phoneNumber || currentUser?.email || 'Verified Student Account'}
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full font-label text-[10px] font-bold shrink-0 ${
                currentUser?.admissionStatus === 'Admitted'
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-light-primary-container text-light-on-primary-container'
              }`}
            >
              {currentUser?.admissionStatus || 'Active'}
            </span>
          </div>

          {/* Curriculum & Timezone Switcher */}
          <div className="bg-light-surface-container-lowest rounded-xl border border-light-outline-variant/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-[11px] font-semibold text-light-on-surface-variant uppercase tracking-wider">
                Learning Track
              </span>
              <button
                type="button"
                onClick={() => navigate('international')}
                className="font-label text-[11px] font-semibold text-light-secondary hover:underline cursor-pointer"
              >
                Open Desktop IGCSE View →
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 bg-light-surface-container p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setStudentCurriculum('cbse')}
                className={`py-1.5 rounded-md font-label text-xs font-semibold cursor-pointer ${
                  !isIGCSE ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
                }`}
              >
                Standard (CBSE India)
              </button>
              <button
                type="button"
                onClick={() => setStudentCurriculum('igcse')}
                className={`py-1.5 rounded-md font-label text-xs font-semibold cursor-pointer ${
                  isIGCSE ? 'bg-light-secondary text-light-on-secondary' : 'text-light-on-surface-variant'
                }`}
              >
                International (IGCSE)
              </button>
            </div>
            {isIGCSE && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-light-on-surface-variant">Time Zone:</span>
                <div className="flex gap-1">
                  {(['GST', 'GMT', 'SGT', 'EST'] as TimezoneCode[]).map((tz) => (
                    <button
                      key={tz}
                      type="button"
                      onClick={() => setTimezone(tz)}
                      className={`px-2 py-0.5 rounded font-mono text-[11px] cursor-pointer ${
                        timezone === tz
                          ? 'bg-light-primary text-light-on-primary'
                          : 'bg-light-surface-container text-light-on-surface-variant'
                      }`}
                    >
                      {tz}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-3.5">
              <p className="font-label text-xs text-light-on-surface-variant">Attendance</p>
              <p className="font-display text-2xl text-light-primary tabular-nums mt-1">
                {isIGCSE ? '97.8%' : '96.0%'}
              </p>
              <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[10px] font-semibold">
                Above 90% Target
              </span>
            </div>
            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-3.5">
              <p className="font-label text-xs text-light-on-surface-variant">Fee Status</p>
              <p className="font-display text-2xl text-light-primary tabular-nums mt-1">
                {isIGCSE ? 'Paid' : '₹2,500'}
              </p>
              <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[10px] font-semibold">
                {isIGCSE ? 'Nov Term Cleared' : 'Nov Receipt #8842'}
              </span>
            </div>
          </div>

          {/* Live Class Banner */}
          <div className="rounded-xl bg-light-primary text-light-on-primary p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-[10px] font-bold uppercase tracking-wider">
                Live Now
              </span>
              <span className="font-mono text-xs text-light-primary-container">
                {isIGCSE ? TZ_SCHEDULE[timezone].slot1 : '04:00 PM IST'}
              </span>
            </div>
            <div>
              <h2 className="font-title text-base font-bold">
                {isIGCSE
                  ? 'IGCSE Coordinated Science: Cellular Respiration Lab'
                  : 'Class 12 Biology: Human Circulatory System & ECG'}
              </h2>
              <p className="text-xs text-light-primary-container/90 mt-0.5">
                {isIGCSE ? 'Mentor: Chand Sir • Global Batch' : 'Dr. Rajeshwar Mishra • Interactive Whiteboard'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const acc = getAccess('live');
                  if (!acc.allowed) {
                    showToast(`Live Classroom is ${acc.text}. Contact Sobhan/Allalpatti office to activate.`);
                    return;
                  }
                  navigate('classroom');
                }}
                className="flex-1 py-2 rounded-lg bg-light-surface-container-lowest text-light-primary font-label text-xs font-bold hover:bg-light-primary-container transition-colors cursor-pointer"
              >
                Join Live Classroom
              </button>
              <span className={`px-2 py-1 rounded text-[10px] font-label font-semibold ${getAccess('live').cls}`}>
                {getAccess('live').text}
              </span>
            </div>
          </div>

          {/* Today's Timetable */}
          <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-title text-sm font-bold text-light-primary">Today’s Timetable</h3>
              <span className="font-mono text-[11px] text-light-on-surface-variant">
                {isIGCSE ? timezone : 'IST (Darbhanga)'}
              </span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-light-surface-container-low">
                <div>
                  <p className="font-semibold text-light-primary">
                    {isIGCSE ? 'Physics: Electromagnetism' : 'Biology: Molecular Inheritance'}
                  </p>
                  <p className="text-light-on-surface-variant">Smart Board + 3D Lab</p>
                </div>
                <span className="font-mono font-semibold text-light-secondary">
                  {isIGCSE ? TZ_SCHEDULE[timezone].slot1 : '04:00 PM'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-light-surface-container-low">
                <div>
                  <p className="font-semibold text-light-primary">
                    {isIGCSE ? 'Chemistry: Bonding & VSEPR' : 'Chemistry: Coordination Compounds'}
                  </p>
                  <p className="text-light-on-surface-variant">Prof. Vivek Narayan</p>
                </div>
                <span className="font-mono font-semibold text-light-primary">
                  {isIGCSE ? TZ_SCHEDULE[timezone].slot2 : '05:30 PM'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-light-surface-container-low">
                <div>
                  <p className="font-semibold text-light-primary">Weekly CBT Practice Quiz</p>
                  <p className="text-light-on-surface-variant">Timed Proctored Assessment</p>
                </div>
                <span className="font-mono font-semibold text-light-primary">
                  {isIGCSE ? TZ_SCHEDULE[timezone].slot3 : '07:00 PM'}
                </span>
              </div>
            </div>
          </section>

          {/* Quick Actions Grid */}
          <section className="space-y-2.5">
            <h3 className="font-title text-sm font-bold text-light-primary">Quick Learning Hub</h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Study Notes', icon: 'menu_book', key: 'notes' as FeatureKey, action: () => navigate('library') },
                { label: 'Online Exam', icon: 'quiz', key: 'tests' as FeatureKey, action: () => navigate('exam') },
                {
                  label: 'Assignments',
                  icon: 'assignment',
                  key: 'notes' as FeatureKey,
                  action: () => setShowAssignmentsModal(true),
                },
                { label: 'Recordings', icon: 'video_library', key: 'recordings' as FeatureKey, action: () => navigate('videos') },
                { label: 'Science Lab', icon: 'science', key: 'labs' as FeatureKey, action: () => navigate('science-lab') },
                { label: 'Video Lectures', icon: 'play_circle', key: 'videos' as FeatureKey, action: () => navigate('videos') },
              ].map((item) => {
                const badge = getAccess(item.key);
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      if (!badge.allowed && item.label !== 'Assignments') {
                        showToast(`${item.label} is currently ${badge.text}.`);
                        return;
                      }
                      item.action();
                    }}
                    className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/70 p-3.5 text-left hover:border-light-secondary transition-colors space-y-2 cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="material-symbols-outlined text-2xl text-light-secondary">{item.icon}</span>
                      <span className={`px-1.5 py-0.5 rounded font-label text-[10px] font-semibold ${badge.cls}`}>
                        {badge.text}
                      </span>
                    </div>
                    <p className="font-title text-sm font-bold text-light-primary">{item.label}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Adaptive Learning AI Plan */}
          <section className="rounded-xl bg-light-tertiary-container/40 border border-light-tertiary/30 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-title text-sm font-bold text-light-primary flex items-center gap-1.5">
                <span className="material-symbols-outlined text-lg text-light-tertiary">auto_awesome</span>
                Adaptive Study Plan
              </span>
              <span className="px-2 py-0.5 rounded-full bg-light-tertiary text-light-on-tertiary font-label text-[10px] font-semibold">
                Priority Focus
              </span>
            </div>
            <p className="text-xs text-light-on-surface-variant">
              Based on your last CBT test (85%) and video retention, focus 20 mins on{' '}
              <strong>Cardiac Cycle Valves</strong> &amp; <strong>VSEPR Lone-Pair Angles</strong>.
            </p>
            <button
              type="button"
              onClick={() => navigate('sim-player')}
              className="w-full py-2 rounded-lg bg-light-tertiary text-light-on-tertiary font-label text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Launch Recommended 3D Lab
            </button>
          </section>

          {/* Self-Service Password Management */}
          <ChangePasswordCard compact />

          {/* Announcements */}
          <section className="space-y-2.5">
            <h3 className="font-title text-sm font-bold text-light-primary">Institute Announcements</h3>
            <div className="space-y-2.5">
              {announcements.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-[10px] font-semibold text-light-secondary">{a.target}</span>
                    <span className="font-mono text-[10px] text-light-outline">{a.date}</span>
                  </div>
                  <p className="font-title text-sm font-bold text-light-primary">{a.title}</p>
                  <p className="text-xs text-light-on-surface-variant">{a.body}</p>
                </div>
              ))}
            </div>
          </section>
        </main>

        {/* Assignments Modal */}
        {showAssignmentsModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-light-surface-container-lowest p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg text-light-primary">Pending Assignments</h3>
                <button
                  type="button"
                  onClick={() => setShowAssignmentsModal(false)}
                  className="p-1 text-light-outline hover:text-light-primary cursor-pointer"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
              <div className="space-y-2.5 text-xs">
                {assignments.length > 0 ? (
                  assignments.map((asg, idx) => (
                    <div key={asg.id} className="p-3 rounded-lg bg-light-surface-container-low space-y-1">
                      <p className="font-bold text-light-primary">
                        {idx + 1}. {asg.title}
                      </p>
                      <p className="text-light-on-surface-variant">
                        {asg.subject} • {asg.batch} • Due {asg.dueDate}
                      </p>
                    </div>
                  ))
                ) : (
                  <>
                    <div className="p-3 rounded-lg bg-light-surface-container-low space-y-1">
                      <p className="font-bold text-light-primary">1. Lac Operon &amp; DNA Replication Worksheet</p>
                      <p className="text-light-on-surface-variant">Due Tomorrow • Submit PDF in Study Library</p>
                    </div>
                    <div className="p-3 rounded-lg bg-light-surface-container-low space-y-1">
                      <p className="font-bold text-light-primary">2. VSEPR Molecular Geometry Lab Report</p>
                      <p className="text-light-on-surface-variant">Due Friday • Interactive 3D Lab</p>
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAssignmentsModal(false);
                  showToast('Assignment submission reminder saved.');
                }}
                className="w-full py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold cursor-pointer"
              >
                Mark Reviewed
              </button>
            </div>
          </div>
        )}

        {/* Mobile Bottom Navigation */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-light-surface-container-lowest border-t border-light-outline-variant/70 px-2 py-1.5 grid grid-cols-5 z-30">
          {[
            { label: 'Home', icon: 'home', active: true, action: () => {} },
            { label: 'Classes', icon: 'cast_for_education', active: false, action: () => navigate('classroom') },
            { label: 'Tests', icon: 'quiz', active: false, action: () => navigate('exam') },
            { label: 'Notes', icon: 'menu_book', active: false, action: () => navigate('library') },
            { label: 'Lab', icon: 'science', active: false, action: () => navigate('science-lab') },
          ].map((nav) => (
            <button
              key={nav.label}
              type="button"
              onClick={nav.action}
              className={`flex flex-col items-center py-1 rounded-md cursor-pointer ${
                nav.active ? 'text-light-primary font-bold' : 'text-light-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-xl">{nav.icon}</span>
              <span className="font-label text-[10px]">{nav.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
};
