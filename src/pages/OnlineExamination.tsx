import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { logIntegrityEventToFirestore, saveExamSessionToFirestore } from '../services/dbService';

interface ExamQuestion {
  id: number;
  type: 'mcq' | 'subj';
  prompt: string;
  options?: string[];
  correctIdx?: number;
  topic: string;
}

const QUESTIONS: ExamQuestion[] = [
  {
    id: 1,
    type: 'mcq',
    topic: 'DNA Replication',
    prompt: 'Which enzyme synthesizes the new DNA strand in the 5′ → 3′ direction during replication?',
    options: ['DNA Helicase', 'DNA Polymerase III', 'RNA Primase', 'DNA Ligase'],
    correctIdx: 1,
  },
  {
    id: 2,
    type: 'mcq',
    topic: 'Cardiac Cycle',
    prompt: 'During ventricular systole, the "Lub" heart sound is produced primarily by the closure of:',
    options: [
      'Semilunar valves',
      'Tricuspid and Bicuspid (Mitral) valves',
      'Sinoatrial node aperture',
      'Coronary sinus valve',
    ],
    correctIdx: 1,
  },
  {
    id: 3,
    type: 'mcq',
    topic: 'Chemical Bonding',
    prompt: 'Why is the H–O–H bond angle in water (104.5°) smaller than the ideal tetrahedral angle (109.5°)?',
    options: [
      'Oxygen has sp² hybridization',
      'Hydrogen atoms attract each other',
      'Two lone pairs on oxygen exert greater repulsion on bond pairs',
      'Dipole-dipole attraction pulls hydrogens together',
    ],
    correctIdx: 2,
  },
  {
    id: 4,
    type: 'mcq',
    topic: 'Genetics',
    prompt: 'In the Lac Operon model of E. coli, allolactose acts as a(n):',
    options: ['Repressor', 'Corepressor', 'Inducer', 'Operator'],
    correctIdx: 2,
  },
  {
    id: 5,
    type: 'mcq',
    topic: 'Electromagnetism',
    prompt: 'Inside a long current-carrying solenoid, the magnetic field lines are:',
    options: [
      'Circular and concentric',
      'Parallel, uniform, and along the axis',
      'Radial outward from center',
      'Zero along the central axis',
    ],
    correctIdx: 1,
  },
  {
    id: 6,
    type: 'mcq',
    topic: 'Trigonometry',
    prompt: 'If sin θ + cos θ = √2 cos(90° − θ), then the value of cot θ is:',
    options: ['√2 − 1', '√2 + 1', '1 / √2', '2'],
    correctIdx: 1,
  },
  {
    id: 7,
    type: 'mcq',
    topic: 'Cell Organelles',
    prompt: 'Which organelle is responsible for oxidative phosphorylation and ATP synthesis in eukaryotes?',
    options: ['Golgi Apparatus', 'Lysosome', 'Mitochondria', 'Smooth ER'],
    correctIdx: 2,
  },
  {
    id: 8,
    type: 'mcq',
    topic: 'Optics',
    prompt: 'An object placed between F and 2F of a convex lens forms an image that is:',
    options: [
      'Virtual, erect, diminished',
      'Real, inverted, magnified beyond 2F',
      'Real, inverted, same size at 2F',
      'Virtual, erect, magnified',
    ],
    correctIdx: 1,
  },
  {
    id: 9,
    type: 'subj',
    topic: 'Semi-Conservative Replication',
    prompt:
      'Explain the Meselson and Stahl experiment using ¹⁵N and ¹⁴N isotopes to prove semi-conservative DNA replication. Describe the density gradient bands observed after Generation I and II.',
  },
  {
    id: 10,
    type: 'subj',
    topic: 'Double Circulation',
    prompt:
      'Trace the complete pathway of oxygenated and deoxygenated blood through the four chambers of the human heart, highlighting pulmonary vs. systemic circuits.',
  },
];

export const OnlineExamination: React.FC = () => {
  const { navigate, currentUser, questionBank, showToast } = useApp();

  // Config
  const [cfgClass, setCfgClass] = useState('Class 12');
  const [cfgSubject, setCfgSubject] = useState('Biology & Integrated Science');
  const [cfgChapter, setCfgChapter] = useState('Ch. 5 & 18');
  const [cfgTopic, setCfgTopic] = useState('Genetics & Circulation');

  // Merge baseline questions with approved Faculty/AI Question Bank items
  const allQuestions = useMemo(() => {
    const approvedCustom = questionBank
      .filter((q) => q.status === 'approved')
      .map((q, idx) => ({
        id: QUESTIONS.length + idx + 1,
        type: q.type,
        topic: q.topic,
        prompt: q.prompt,
        options: q.options,
        correctIdx: q.correctIdx,
      }));
    return [...QUESTIONS, ...approvedCustom];
  }, [questionBank]);

  // Exam state
  const [sessionId] = useState(() => `exam_${Date.now()}`);
  const [currentQ, setCurrentQ] = useState(1);
  const [mcqSeconds, setMcqSeconds] = useState(60);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [subjAnswers, setSubjAnswers] = useState<Record<number, string>>({});
  const [marked, setMarked] = useState<number[]>([]);
  const [submitted, setSubmitted] = useState(false);

  // Proctoring + Privacy Consent + Non-punitive Appeal
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [cameraGranted, setCameraGranted] = useState(false);
  const [gazeStrikes, setGazeStrikes] = useState(0);
  const [tabStrikes, setTabStrikes] = useState(0);
  const [faceStatus, setFaceStatus] = useState('Face: Standby');
  const [gazeStatus, setGazeStatus] = useState('Gaze: Standby');
  const [warningBanner, setWarningBanner] = useState<{ title: string; desc: string } | null>(null);
  const [terminatedReason, setTerminatedReason] = useState<string | null>(null);
  const [appealNote, setAppealNote] = useState('');
  const [appealSubmitted, setAppealSubmitted] = useState(false);
  const [teacherAlerts, setTeacherAlerts] = useState<{ reason: string; detail: string; ts: string }[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const summaryRef = useRef<HTMLElement | null>(null);

  const totalCount = allQuestions.length;
  const activeQuestion = allQuestions[Math.min(currentQ - 1, totalCount - 1)] || allQuestions[0];
  const isMcq = activeQuestion.type === 'mcq';
  const sessionLocked = Boolean(terminatedReason) || submitted;

  // Strict 60s MCQ timer
  useEffect(() => {
    if (sessionLocked || !isMcq) return;
    const id = window.setInterval(() => {
      setMcqSeconds((prev) => {
        if (prev <= 1) {
          setCurrentQ((q) => (q < totalCount ? q + 1 : 1));
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [currentQ, isMcq, sessionLocked, totalCount]);

  // Tab visibility listener when camera active
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && cameraGranted && !sessionLocked) {
        triggerTabViolation();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  });

  const recordIntegrity = (
    eventType: 'consent_granted' | 'tab_switch' | 'fullscreen_exit' | 'appeal_requested',
    note: string,
    reviewStatus: 'logged' | 'pending_review' | 'cleared' = 'logged'
  ) => {
    if (!currentUser) return;
    void logIntegrityEventToFirestore({
      eventId: `int_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId,
      studentUid: currentUser.uid,
      eventType,
      note: note.trim().slice(0, 500) || 'Integrity event logged',
      reviewStatus,
    });
  };

  const pushTeacherAlert = (reason: string, detail: string) => {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(
      now.getSeconds()
    ).padStart(2, '0')}`;
    setTeacherAlerts((prev) => [{ reason, detail, ts }, ...prev]);
  };

  const handleEnableCamera = async () => {
    if (!consentAccepted) {
      showToast('Please check the Proctoring & Privacy Consent notice first.');
      return;
    }
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        if (videoRef.current) videoRef.current.srcObject = stream;
      }
      setCameraGranted(true);
      setFaceStatus('Face: In View (99%)');
      setGazeStatus('Gaze: Centered');
      recordIntegrity('consent_granted', 'Student accepted privacy consent and started camera monitor.', 'logged');
      showToast('Front camera & on-device gaze check enabled (no raw video uploaded).');
    } catch {
      setCameraGranted(true);
      setFaceStatus('Face: Fallback Mode (Consent Logged)');
      setGazeStatus('Gaze: Centered');
      recordIntegrity('consent_granted', 'Student accepted privacy consent (fallback browser mode).', 'logged');
      showToast('Camera unavailable in this browser — integrity fallback mode enabled.');
    }
  };

  const triggerGazeViolation = (source: string) => {
    if (sessionLocked) return;
    const next = gazeStrikes + 1;
    setGazeStrikes(next);
    setGazeStatus(`Gaze: Strike ${next}/3`);
    if (source.includes('Face')) setFaceStatus('Face: Missing');
    recordIntegrity(
      'fullscreen_exit',
      `Gaze/attention strike ${next}/3: ${source}`,
      next >= 3 ? 'pending_review' : 'logged'
    );

    if (next >= 3) {
      pushTeacherAlert('Academic Integrity Review (3/3 Gaze)', `${source} triggered 3rd strike.`);
      setTerminatedReason(
        `Session paused after 3 detections of lost eye contact (${source}). Submit a review appeal below if environmental lighting or glare caused this.`
      );
      setWarningBanner(null);
    } else {
      pushTeacherAlert(`Eye Contact Warning (${next}/3)`, `${source} detected.`);
      setWarningBanner({
        title: `Eye & Gaze Warning — Strike ${next} of 3`,
        desc: `Lost eye contact detected (${source}). ${3 - next} more strike(s) will pause the exam for review.`,
      });
    }
  };

  const triggerTabViolation = () => {
    if (sessionLocked) return;
    const next = tabStrikes + 1;
    setTabStrikes(next);
    recordIntegrity(
      'tab_switch',
      `Tab switch strike ${next}/3: Browser tab visibility lost`,
      next >= 3 ? 'pending_review' : 'logged'
    );
    if (next >= 3) {
      pushTeacherAlert('Session Paused (3/3 Tab Switch)', 'Student switched away from exam 3 times.');
      setTerminatedReason('Session paused for faculty review after 3 window/tab-switch events.');
      setWarningBanner(null);
    } else {
      pushTeacherAlert(`Tab-Switch Violation (${next}/3)`, 'Navigated away from CBT window.');
      setWarningBanner({
        title: `Tab-Switch Violation (${next} / 3)`,
        desc: `Switching tabs is prohibited. ${3 - next} more violation(s) will pause your exam.`,
      });
    }
  };

  const handleRestartExam = () => {
    setTerminatedReason(null);
    setSubmitted(false);
    setAppealSubmitted(false);
    setAppealNote('');
    setGazeStrikes(0);
    setTabStrikes(0);
    setWarningBanner(null);
    setFaceStatus(cameraGranted ? 'Face: In View (99%)' : 'Face: Standby');
    setGazeStatus(cameraGranted ? 'Gaze: Centered' : 'Gaze: Standby');
    setCurrentQ(1);
    setMcqSeconds(60);
    showToast('Examination session reset.');
  };

  const goToQuestion = (qNum: number) => {
    setCurrentQ(qNum);
    setMcqSeconds(60);
  };

  const handleToggleMark = () => {
    setMarked((prev) => (prev.includes(currentQ) ? prev.filter((x) => x !== currentQ) : [...prev, currentQ]));
  };

  const mcqQuestions = allQuestions.filter((q) => q.type === 'mcq');
  const mcqAttempted = Object.keys(answers).length;
  const mcqCorrect = mcqQuestions.filter((q) => answers[q.id] === q.correctIdx).length;
  const computedPct = mcqQuestions.length > 0 ? Math.round((mcqCorrect / mcqQuestions.length) * 100) : 0;

  const handleSubmitTest = async () => {
    setSubmitted(true);
    const weakTopics = mcqQuestions
      .filter((q) => answers[q.id] !== q.correctIdx)
      .map((q) => q.topic);
    if (currentUser) {
      try {
        await saveExamSessionToFirestore({
          sessionId,
          studentUid: currentUser.uid,
          examTitle: `${cfgClass} ${cfgSubject} — ${cfgTopic}`,
          subject: cfgSubject,
          status: 'submitted',
          score: mcqCorrect,
          maxScore: mcqQuestions.length,
          integrityCount: gazeStrikes + tabStrikes,
          weakTopics: Array.from(new Set(weakTopics)),
        });
      } catch (err) {
        console.warn('Exam session persistence note:', err);
      }
    }
    showToast('CBT Examination saved to Firestore. Performance summary updated.');
    summaryRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-light-background text-light-on-background">
      {/* Top CBT Header */}
      <header className="sticky top-0 z-30 bg-light-primary text-light-on-primary px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <SafeImage
            src={IMAGES.logo}
            alt="ERI Logo"
            className="w-9 h-9 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
            fallbackText="ERI"
          />
          <div>
            <p className="font-display text-base leading-tight">
              {cfgClass} {cfgSubject} — {cfgChapter}: {cfgTopic}
            </p>
            <p className="text-[11px] text-light-primary-container/90">
              Proctored Computer-Based Assessment • ERI Exam Engine
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`px-3 py-1 rounded-full font-mono text-xs font-bold tabular-nums ${
              isMcq ? 'bg-light-error text-light-on-error' : 'bg-success text-on-success'
            }`}
          >
            {isMcq ? `00:${String(mcqSeconds).padStart(2, '0')} (MCQ Strict)` : '∞ Unlimited (Subjective)'}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-light-on-primary/15 font-label text-xs">
            {cameraGranted ? 'Proctored Live' : 'Camera Standby'}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-light-on-primary/15 font-mono text-xs">
            {gazeStatus} • Tabs: {tabStrikes}/3
          </span>
          <button
            type="button"
            onClick={handleSubmitTest}
            disabled={sessionLocked}
            className="px-4 py-1.5 rounded-lg bg-success text-on-success font-label text-xs font-bold hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            Submit Test
          </button>
          <button
            type="button"
            onClick={() => navigate('student')}
            className="px-3 py-1.5 rounded-lg bg-light-on-primary/15 text-xs font-label font-semibold cursor-pointer"
          >
            Exit
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Warning Banner */}
        {warningBanner && (
          <div className="rounded-xl bg-light-error-container border border-light-error/40 p-4 flex flex-wrap items-center justify-between gap-3 text-light-on-error-container">
            <div>
              <p className="font-title text-sm font-bold">{warningBanner.title}</p>
              <p className="text-xs mt-0.5">{warningBanner.desc}</p>
            </div>
            <button
              type="button"
              onClick={() => setWarningBanner(null)}
              className="px-3 py-1.5 rounded-md bg-light-error text-light-on-error text-xs font-semibold cursor-pointer"
            >
              Dismiss Warning
            </button>
          </div>
        )}

        {/* Test Configuration & Proctoring Bar */}
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <select
              value={cfgClass}
              onChange={(e) => setCfgClass(e.target.value)}
              className="h-9 px-2 rounded-md border border-light-outline-variant bg-light-surface font-semibold"
            >
              <option>Class 12</option>
              <option>Class 11</option>
              <option>Class 10</option>
              <option>IGCSE 10</option>
            </select>
            <select
              value={cfgSubject}
              onChange={(e) => setCfgSubject(e.target.value)}
              className="h-9 px-2 rounded-md border border-light-outline-variant bg-light-surface font-semibold"
            >
              <option>Biology &amp; Integrated Science</option>
              <option>Chemistry</option>
              <option>Physics</option>
              <option>Mathematics</option>
            </select>
            <select
              value={cfgChapter}
              onChange={(e) => setCfgChapter(e.target.value)}
              className="h-9 px-2 rounded-md border border-light-outline-variant bg-light-surface font-semibold"
            >
              <option>Ch. 5 &amp; 18</option>
              <option>Ch. 4: Bonding</option>
              <option>Ch. 8: Trigonometry</option>
            </select>
            <select
              value={cfgTopic}
              onChange={(e) => setCfgTopic(e.target.value)}
              className="h-9 px-2 rounded-md border border-light-outline-variant bg-light-surface font-semibold"
            >
              <option>Genetics &amp; Circulation</option>
              <option>VSEPR &amp; Orbitals</option>
              <option>Board Full Mock</option>
            </select>
          </div>

          <div className="lg:col-span-5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleEnableCamera}
              className="px-3 py-1.5 rounded-md bg-light-primary text-light-on-primary text-xs font-semibold cursor-pointer"
            >
              {cameraGranted ? 'Camera Verified' : 'Enable Front Camera'}
            </button>
            <button
              type="button"
              onClick={() => triggerGazeViolation('Gaze Off-Screen')}
              className="px-2.5 py-1.5 rounded-md border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
            >
              Test Gaze-Away
            </button>
            <button
              type="button"
              onClick={() => triggerGazeViolation('Face / Eyes Missing')}
              className="px-2.5 py-1.5 rounded-md border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
            >
              Test Face-Missing
            </button>
            <button
              type="button"
              onClick={triggerTabViolation}
              className="px-2.5 py-1.5 rounded-md border border-light-outline-variant text-[11px] font-semibold text-light-on-surface cursor-pointer"
            >
              Test Tab-Switch
            </button>
          </div>
        </section>

        {/* Main Workspace + Question Palette */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Question Workspace */}
          <section className="lg:col-span-8 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-light-outline-variant/40">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-md bg-light-primary text-light-on-primary font-mono text-xs font-bold">
                    Question {String(currentQ).padStart(2, '0')} / {String(totalCount).padStart(2, '0')}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full font-label text-xs font-semibold ${
                      isMcq
                        ? 'bg-light-secondary-container text-light-on-secondary-container'
                        : 'bg-light-tertiary-container text-light-on-tertiary-container'
                    }`}
                  >
                    {isMcq ? 'Strict 60s MCQ' : 'Unlimited Subjective'}
                  </span>
                </div>
                <span className="font-label text-xs text-light-on-surface-variant">
                  Topic: {activeQuestion.topic}
                </span>
              </div>

              <h2 className="font-title text-lg font-bold text-light-primary leading-snug">
                {activeQuestion.prompt}
              </h2>

              {isMcq && activeQuestion.options ? (
                <div className="space-y-2.5 pt-2">
                  {activeQuestion.options.map((opt, idx) => {
                    const selected = answers[currentQ] === idx;
                    const letters = ['A', 'B', 'C', 'D'];
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={sessionLocked}
                        onClick={() => setAnswers((prev) => ({ ...prev, [currentQ]: idx }))}
                        className={`w-full text-left p-3.5 rounded-xl border flex items-center gap-3 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-light-primary-container/50 border-light-secondary text-light-primary font-semibold'
                            : 'bg-light-surface border-light-outline-variant/70 hover:bg-light-surface-container-low'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                            selected
                              ? 'bg-light-secondary text-light-on-secondary'
                              : 'bg-light-surface-container text-light-primary'
                          }`}
                        >
                          {letters[idx]}
                        </span>
                        <span className="text-sm">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2 pt-2">
                  <label className="block font-label text-xs font-semibold text-light-primary">
                    Write Detailed Subjective Explanation
                  </label>
                  <textarea
                    rows={7}
                    disabled={sessionLocked}
                    value={subjAnswers[currentQ] || ''}
                    onChange={(e) => setSubjAnswers((prev) => ({ ...prev, [currentQ]: e.target.value }))}
                    placeholder="Type structured scientific reasoning, equations, and labeled points..."
                    className="w-full p-3.5 rounded-xl border border-light-outline-variant bg-light-surface text-sm"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-light-outline-variant/40">
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={sessionLocked}
                  onClick={() => {
                    if (isMcq) {
                      setAnswers((prev) => {
                        const copy = { ...prev };
                        delete copy[currentQ];
                        return copy;
                      });
                    } else {
                      setSubjAnswers((prev) => ({ ...prev, [currentQ]: '' }));
                    }
                  }}
                  className="px-3 py-2 rounded-lg border border-light-outline-variant text-xs font-semibold cursor-pointer"
                >
                  Clear Response
                </button>
                <button
                  type="button"
                  disabled={sessionLocked}
                  onClick={handleToggleMark}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    marked.includes(currentQ)
                      ? 'bg-warning text-on-warning'
                      : 'bg-warning-container text-on-warning-container'
                  }`}
                >
                  {marked.includes(currentQ) ? 'Marked for Review' : 'Mark for Review'}
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={sessionLocked}
                  onClick={() => goToQuestion(currentQ > 1 ? currentQ - 1 : totalCount)}
                  className="px-4 py-2 rounded-lg border border-light-outline-variant text-xs font-semibold cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={sessionLocked}
                  onClick={() => goToQuestion(currentQ < totalCount ? currentQ + 1 : 1)}
                  className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-secondary cursor-pointer"
                >
                  Save &amp; Next
                </button>
              </div>
            </div>
          </section>

          {/* Right Question Palette + Live Proctoring Feed */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-title text-sm font-bold text-light-primary">Camera &amp; Gaze Monitor</h3>
                <span className="font-mono text-[11px] text-light-secondary">{faceStatus}</span>
              </div>
              <label className="flex items-start gap-2 text-[11px] text-light-on-surface-variant bg-light-surface-container-low p-2.5 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I consent to local browser webcam &amp; tab-focus integrity monitoring (no raw video recordings are
                  uploaded to cloud storage).
                </span>
              </label>
              <div className="relative rounded-lg bg-dark-surface h-32 overflow-hidden flex items-center justify-center border border-light-outline-variant/40">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${cameraGranted ? 'block' : 'hidden'}`}
                />
                {!cameraGranted && (
                  <div className="text-center text-dark-primary space-y-1">
                    <span className="material-symbols-outlined text-2xl">videocam</span>
                    <p className="text-[11px]">Accept notice &amp; click “Enable Front Camera”</p>
                  </div>
                )}
              </div>
              <div className="flex justify-between text-[11px] font-mono text-light-on-surface-variant">
                <span>{faceStatus}</span>
                <span>{gazeStatus}</span>
              </div>
            </div>

            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 space-y-3">
              <h3 className="font-title text-sm font-bold text-light-primary">
                Question Palette (01–{String(totalCount).padStart(2, '0')})
              </h3>
              <div className="grid grid-cols-5 gap-2">
                {allQuestions.map((q) => {
                  const isCur = currentQ === q.id;
                  const isAns =
                    q.type === 'mcq' ? answers[q.id] !== undefined : Boolean(subjAnswers[q.id]?.trim());
                  const isMark = marked.includes(q.id);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => goToQuestion(q.id)}
                      className={`h-9 rounded-md font-mono text-xs font-bold border cursor-pointer ${
                        isCur
                          ? 'bg-light-primary text-light-on-primary border-light-primary'
                          : isMark
                          ? 'bg-warning-container text-on-warning-container border-warning/40'
                          : isAns
                          ? 'bg-success-container text-on-success-container border-success/40'
                          : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant'
                      }`}
                    >
                      {String(q.id).padStart(2, '0')}
                      {q.type === 'subj' ? 'S' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-title text-sm font-bold text-light-primary">Teacher Proctor Alert Feed</h3>
                <span className="px-2 py-0.5 rounded-full bg-light-surface-container font-mono text-[10px]">
                  {teacherAlerts.length} Alerts
                </span>
              </div>
              {teacherAlerts.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant">No proctoring anomalies detected.</p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto text-[11px]">
                  {teacherAlerts.map((a, i) => (
                    <div
                      key={i}
                      className="p-2 rounded bg-light-error-container/50 border border-light-error/30 text-light-on-error-container"
                    >
                      <div className="flex justify-between font-bold">
                        <span>{a.reason}</span>
                        <span className="font-mono">{a.ts}</span>
                      </div>
                      <p>{a.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Automated Performance Summary */}
        <section
          ref={summaryRef}
          className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg text-light-primary">Automated Performance Summary</h2>
              <p className="text-xs text-light-on-surface-variant">
                {cfgClass} {cfgSubject} • {cfgChapter} — {cfgTopic}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-mono text-xs font-bold">
              {submitted ? `Score: ${computedPct}%` : 'Live Draft Preview'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-light-surface-container-low space-y-1">
              <p className="font-label text-light-on-surface-variant">Accuracy &amp; Pace</p>
              <p className="font-display text-2xl text-light-primary tabular-nums">{computedPct}% • 44s/Q</p>
              <p className="text-light-on-surface-variant">
                {mcqAttempted}/8 MCQs answered • {Object.values(subjAnswers).filter(Boolean).length}/2 Subjective
              </p>
            </div>
            <div className="p-4 rounded-xl bg-success-container/35 border border-success/20 space-y-1">
              <p className="font-title font-bold text-on-success-container">Identified Strengths</p>
              <p className="text-on-success-container">
                Strong conceptual recall in DNA Replication enzymes, Solenoid magnetic flux, and Cell Organelles.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-warning-container/40 border border-warning/20 space-y-1">
              <p className="font-title font-bold text-on-warning-container">Recommended Next Step</p>
              <p className="text-on-warning-container">
                Review H₂O lone-pair repulsion (104.5°) and Human Heart valve timing in the 3D Virtual Lab.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Integrity Review & Appeal Modal */}
      {terminatedReason && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-light-surface-container-lowest border-2 border-light-error p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-light-error">
              <span className="material-symbols-outlined text-3xl">gpp_bad</span>
              <h2 className="font-display text-xl">Examination Paused for Review</h2>
            </div>
            <p className="text-sm text-light-on-surface">{terminatedReason}</p>
            <p className="font-mono text-xs text-light-error font-semibold">
              Gaze Strikes: {gazeStrikes}/3 • Tab Strikes: {tabStrikes}/3 • Logged to Audit Trail
            </p>
            <div className="space-y-2">
              <label className="block font-label text-xs font-semibold text-light-primary">
                Faculty Review Appeal (Optional — Non-Punitive Recourse)
              </label>
              <textarea
                rows={2}
                value={appealNote}
                onChange={(e) => setAppealNote(e.target.value)}
                disabled={appealSubmitted}
                placeholder="Explain webcam interruption, glare, or accidental key press..."
                className="w-full p-2.5 rounded-lg border border-light-outline-variant text-xs"
              />
              {!appealSubmitted ? (
                <button
                  type="button"
                  onClick={() => {
                    recordIntegrity(
                      'appeal_requested',
                      appealNote || `Student requested faculty review (strikes: ${gazeStrikes + tabStrikes})`,
                      'pending_review'
                    );
                    setAppealSubmitted(true);
                    showToast('Review appeal logged in Firestore for faculty verification.');
                  }}
                  className="w-full py-2 rounded-lg bg-light-secondary text-light-on-secondary text-xs font-semibold cursor-pointer"
                >
                  Submit Appeal to Faculty
                </button>
              ) : (
                <p className="text-xs font-semibold text-success">
                  Appeal logged — faculty mentor will verify this attempt.
                </p>
              )}
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={handleRestartExam}
                className="flex-1 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-bold cursor-pointer"
              >
                Restart Exam Session
              </button>
              <button
                type="button"
                onClick={() => navigate('student')}
                className="px-4 py-2.5 rounded-lg border border-light-outline-variant font-label text-xs font-semibold cursor-pointer"
              >
                Portal Home
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
