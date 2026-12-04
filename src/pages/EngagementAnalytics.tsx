import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';

interface RiskStudent {
  id: string;
  name: string;
  batch: string;
  videoCompletion: number;
  practiceRate: number;
  dropOffPoint: string;
  riskScore: number;
  riskLevel: 'Critical' | 'Moderate' | 'On Track';
}

const ROSTER: RiskStudent[] = [
  {
    id: 'r1',
    name: 'Karan Verma',
    batch: 'Class 12 Bio-A',
    videoCompletion: 34,
    practiceRate: 28,
    dropOffPoint: '09:15 (Electrostatic / Genetics)',
    riskScore: 92,
    riskLevel: 'Critical',
  },
  {
    id: 'r2',
    name: 'Rohan Das',
    batch: 'Class 12 Bio-A',
    videoCompletion: 41,
    practiceRate: 35,
    dropOffPoint: '11:40 (Cardiac Valves)',
    riskScore: 86,
    riskLevel: 'Critical',
  },
  {
    id: 'r3',
    name: 'Meera Singh',
    batch: 'Class 11 Bio-B',
    videoCompletion: 56,
    practiceRate: 48,
    dropOffPoint: '14:20 (VSEPR Orbitals)',
    riskScore: 74,
    riskLevel: 'Moderate',
  },
  {
    id: 'r4',
    name: 'Ananya Jha',
    batch: 'Class 11 Bio-B',
    videoCompletion: 72,
    practiceRate: 68,
    dropOffPoint: '18:50 (Practice Q7)',
    riskScore: 48,
    riskLevel: 'Moderate',
  },
  {
    id: 'r5',
    name: 'Aarav Kumar',
    batch: 'Class 12 Bio-A',
    videoCompletion: 94,
    practiceRate: 92,
    dropOffPoint: 'Completed Full Module',
    riskScore: 12,
    riskLevel: 'On Track',
  },
  {
    id: 'r6',
    name: 'Zoya Rahman',
    batch: 'Class 12 Bio-A',
    videoCompletion: 98,
    practiceRate: 96,
    dropOffPoint: 'Completed Full Module',
    riskScore: 8,
    riskLevel: 'On Track',
  },
];

export const EngagementAnalytics: React.FC = () => {
  const { navigate, examSessions, videoProgress, addAnnouncement, showToast } = useApp();
  const [batchFilter, setBatchFilter] = useState('All Assigned Batches');
  const [timeRange, setTimeRange] = useState('Last 14 Days');
  const [riskFilter, setRiskFilter] = useState<'All' | 'Critical' | 'Moderate' | 'On Track'>('All');
  const [intervenedIds, setIntervenedIds] = useState<string[]>([]);

  const syncedVideoEntries = Object.values(videoProgress);
  const avgSyncedVideoCompletion =
    syncedVideoEntries.length > 0
      ? Math.round(syncedVideoEntries.reduce((a, v) => a + v.progressPct, 0) / syncedVideoEntries.length)
      : 78.4;

  const avgPracticeScore =
    examSessions.length > 0
      ? Math.round(
          examSessions.reduce((a, s) => a + (s.maxScore > 0 ? (s.score / s.maxScore) * 100 : 0), 0) /
            examSessions.length
        )
      : 82.1;

  const filteredRoster = ROSTER.filter((stu) => {
    const matchRisk = riskFilter === 'All' || stu.riskLevel === riskFilter;
    const matchBatch =
      batchFilter === 'All Assigned Batches' ||
      (batchFilter.includes('12') && stu.batch.includes('12')) ||
      (batchFilter.includes('11') && stu.batch.includes('11'));
    return matchRisk && matchBatch;
  });

  const handleIntervene = (stu: RiskStudent) => {
    if (!intervenedIds.includes(stu.id)) {
      setIntervenedIds((prev) => [...prev, stu.id]);
    }
    addAnnouncement({
      title: `Remedial Mentor Slot: ${stu.name}`,
      target: stu.batch,
      body: `Scheduled 1-on-1 review for drop-off point "${stu.dropOffPoint}" (Risk Score ${stu.riskScore}).`,
      author: 'Dr. Rajeshwar Mishra',
      branchId: 'sobhan',
    });
    showToast(`1-on-1 remedial intervention saved to Firestore for ${stu.name}.`);
  };

  return (
    <div className="min-h-screen bg-light-background text-light-on-background">
      {/* Teacher Header Shell */}
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SafeImage
              src={IMAGES.logo}
              alt="Education Revolution Institute Logo"
              className="w-10 h-10 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
              fallbackText="ERI"
            />
            <div>
              <p className="font-display text-base text-light-primary leading-tight">ERI Teacher Workspace</p>
              <p className="font-label text-[11px] text-light-on-surface-variant">
                Student Engagement &amp; Drop-Off Analytics
              </p>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 font-label text-xs font-semibold">
            <button
              type="button"
              onClick={() => navigate('teacher')}
              className="px-3 py-2 rounded-md text-light-on-surface hover:bg-light-surface-container cursor-pointer"
            >
              Workspace
            </button>
            <button
              type="button"
              onClick={() => navigate('teacher-analytics')}
              className="px-3 py-2 rounded-md bg-light-primary text-light-on-primary cursor-pointer"
            >
              Engagement Analytics
            </button>
            <button
              type="button"
              onClick={() => navigate('classroom')}
              className="px-3 py-2 rounded-md text-light-on-surface hover:bg-light-surface-container cursor-pointer"
            >
              Live Classroom
            </button>
            <button
              type="button"
              onClick={() => navigate('videos')}
              className="px-3 py-2 rounded-md text-light-on-surface hover:bg-light-surface-container cursor-pointer"
            >
              Video Lecture Management
            </button>
            <button
              type="button"
              onClick={() => navigate('library')}
              className="px-3 py-2 rounded-md text-light-on-surface hover:bg-light-surface-container cursor-pointer"
            >
              Study Materials
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <SafeImage
              src={IMAGES.chandSir}
              alt="Dr. Rajeshwar Mishra"
              className="w-9 h-9 rounded-full object-cover object-top border border-light-primary-container shrink-0"
              fallbackText="RM"
            />
            <button
              type="button"
              onClick={() => navigate('teacher')}
              className="px-3 py-1.5 rounded-md border border-light-outline-variant text-xs font-label font-semibold text-light-primary cursor-pointer"
            >
              ← Workspace
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Title & Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-headline-md text-light-primary">
              Student Engagement &amp; Retention Analytics
            </h1>
            <p className="text-xs text-light-on-surface-variant">
              Early-warning drop-off tracking across recorded lectures, practice quizzes, and 3D lab modules.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest text-xs font-semibold"
            >
              <option>All Assigned Batches</option>
              <option>Class 12 • Bio-A</option>
              <option>Class 11 • Bio-B</option>
            </select>
            <select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value)}
              className="h-9 px-3 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest text-xs font-semibold"
            >
              <option>Last 14 Days</option>
              <option>Last 30 Days</option>
              <option>Full Term (Nov 2026)</option>
            </select>
          </div>
        </div>

        {/* 4 KPIs */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
            <p className="font-label text-xs text-light-on-surface-variant">Video Lecture Completion</p>
            <p className="font-display text-2xl text-light-primary tabular-nums mt-1">{avgSyncedVideoCompletion}%</p>
            <span className="text-[11px] text-success font-semibold">
              {syncedVideoEntries.length > 0 ? `${syncedVideoEntries.length} live Firestore records` : `Cohort avg (${timeRange})`}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
            <p className="font-label text-xs text-light-on-surface-variant">Practice / CBT Avg Score</p>
            <p className="font-display text-2xl text-light-primary tabular-nums mt-1">{avgPracticeScore}%</p>
            <span className="text-[11px] text-light-secondary font-semibold">
              {examSessions.length > 0 ? `${examSessions.length} CBT attempts synced` : 'Baseline cohort rate'}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
            <p className="font-label text-xs text-light-on-surface-variant">Avg. Video Drop-Off</p>
            <p className="font-display text-2xl text-light-primary tabular-nums mt-1">18:40</p>
            <span className="text-[11px] text-warning font-semibold">Formula: 0.5·(100−Vid) + 0.5·(100−Prac)</span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
            <p className="font-label text-xs text-light-on-surface-variant">At-Risk Students Flagged</p>
            <p className="font-display text-2xl text-light-error tabular-nums mt-1">
              {ROSTER.filter((r) => r.riskLevel !== 'On Track').length}
            </p>
            <span className="text-[11px] text-light-error font-semibold">
              {ROSTER.filter((r) => r.riskLevel === 'Critical').length} Critical •{' '}
              {ROSTER.filter((r) => r.riskLevel === 'Moderate').length} Moderate
            </span>
          </div>
        </section>

        {/* Retention Curve + Needs Immediate Intervention */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
            <h2 className="font-title text-base font-bold text-light-primary">
              Lecture Retention &amp; Practice Drop-Off Breakdown
            </h2>
            <div className="space-y-3">
              {[
                { segment: '00:00 – 07:00 (Concept Intro)', retention: 96 },
                { segment: '07:00 – 14:00 (3D Diagram Demo)', retention: 84 },
                { segment: '14:00 – 21:00 (Numerical Walkthrough)', retention: 68 },
                { segment: '21:00 – End (Practice Checkpoint)', retention: 59 },
              ].map((b) => (
                <div key={b.segment} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{b.segment}</span>
                    <span className="font-mono text-light-primary tabular-nums">{b.retention}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-light-surface-container overflow-hidden">
                    <div
                      className={`h-full rounded-full ${b.retention >= 80 ? 'bg-success' : b.retention >= 65 ? 'bg-light-secondary' : 'bg-warning'}`}
                      style={{ width: `${b.retention}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
            <h2 className="font-title text-base font-bold text-light-primary">Needs Immediate Intervention</h2>
            <div className="space-y-2.5">
              {ROSTER.slice(0, 3).map((stu) => {
                const done = intervenedIds.includes(stu.id);
                return (
                  <div
                    key={stu.id}
                    className="p-3.5 rounded-xl bg-light-error-container/25 border border-light-error/25 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-title text-sm font-bold text-light-primary">{stu.name}</p>
                        <span className="px-2 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-mono text-[10px] font-bold">
                          Risk {stu.riskScore}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface-variant mt-0.5">
                        {stu.batch} • Drop-off: {stu.dropOffPoint}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleIntervene(stu)}
                      className={`px-3 py-1.5 rounded-lg font-label text-xs font-semibold cursor-pointer ${
                        done
                          ? 'bg-success-container text-on-success-container'
                          : 'bg-light-error text-light-on-error hover:opacity-90'
                      }`}
                    >
                      {done ? 'Alert Dispatched' : 'Send Remedial Alert'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Filterable Roster */}
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-title text-base font-bold text-light-primary">
              Student Drop-Off &amp; Risk Score Roster
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(['All', 'Critical', 'Moderate', 'On Track'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setRiskFilter(lvl)}
                  className={`px-3 py-1 rounded-full font-label text-xs font-semibold cursor-pointer ${
                    riskFilter === lvl
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container text-light-on-surface-variant'
                  }`}
                >
                  {lvl === 'All' ? `All (${ROSTER.length})` : `${lvl} Risk`}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant font-label">
                  <th className="py-2.5 pr-4">Student</th>
                  <th className="py-2.5 pr-4">Batch</th>
                  <th className="py-2.5 pr-4">Video Completion</th>
                  <th className="py-2.5 pr-4">Practice Rate</th>
                  <th className="py-2.5 pr-4">Avg Drop-Off</th>
                  <th className="py-2.5 pr-4">Risk Score</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/40">
                {filteredRoster.map((stu) => (
                  <tr key={stu.id} className="hover:bg-light-surface-container-low/60">
                    <td className="py-3 pr-4 font-bold text-light-primary">{stu.name}</td>
                    <td className="py-3 pr-4 text-light-on-surface-variant">{stu.batch}</td>
                    <td className="py-3 pr-4 font-mono tabular-nums">{stu.videoCompletion}%</td>
                    <td className="py-3 pr-4 font-mono tabular-nums">{stu.practiceRate}%</td>
                    <td className="py-3 pr-4 text-light-on-surface-variant">{stu.dropOffPoint}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-bold ${
                          stu.riskLevel === 'Critical'
                            ? 'bg-light-error-container text-light-on-error-container'
                            : stu.riskLevel === 'Moderate'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-success-container text-on-success-container'
                        }`}
                      >
                        {stu.riskScore} • {stu.riskLevel}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleIntervene(stu)}
                        className="text-light-secondary font-semibold hover:underline cursor-pointer"
                      >
                        {intervenedIds.includes(stu.id) ? 'Sent' : 'Notify'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
};
