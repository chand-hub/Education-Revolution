import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { ChangePasswordCard } from '../components/ChangePasswordCard';
import { saveAttendanceToFirestore } from '../services/dbService';
import { fetchTeacherStudents, generateQuestionsWithAI } from '../services/apiService';
import { QuestionBankItem, TeacherStudentRosterItem } from '../types';

type AttStatus = 'Present' | 'Absent' | 'Late';

const INITIAL_ATTENDANCE: { id: string; name: string; roll: string; status: AttStatus }[] = [
  { id: 's1', name: 'Aarav Kumar', roll: '1042', status: 'Present' },
  { id: 's2', name: 'Zoya Rahman', roll: '1045', status: 'Present' },
  { id: 's3', name: 'Karan Verma', roll: '1051', status: 'Absent' },
  { id: 's4', name: 'Ananya Jha', roll: '1043', status: 'Present' },
  { id: 's5', name: 'Rohan Das', roll: '1054', status: 'Late' },
  { id: 's6', name: 'Meera Singh', roll: '1058', status: 'Present' },
];

export const TeacherPortal: React.FC = () => {
  const { navigate, currentUser, signOut, addAnnouncement, assignments, addAssignment, saveQuestion, showToast } =
    useApp();
  const facultyName = currentUser?.displayName || 'Faculty Member';
  const facultySubtitle = currentUser?.subject || 'Authorized ERI Faculty';
  const [selectedBatch, setSelectedBatch] = useState('Class 12 • Bio-A (Sobhan)');
  const [attendance, setAttendance] = useState(INITIAL_ATTENDANCE);
  const [branchRoster, setBranchRoster] = useState<TeacherStudentRosterItem[]>([]);
  const [savingAtt, setSavingAtt] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annTarget, setAnnTarget] = useState('Class 12 • Bio-A');
  const [annBody, setAnnBody] = useState('');

  // Assignments state
  const [asgTitle, setAsgTitle] = useState('');
  const [asgDue, setAsgDue] = useState('25 Nov 2026');

  // Gemini AI PDF / Topic Question Generator Modal
  const [showCreateTestModal, setShowCreateTestModal] = useState(false);
  const [newTestTitle, setNewTestTitle] = useState('Unit 4: Molecular Genetics CBT');
  const [aiSubject, setAiSubject] = useState('Biology');
  const [aiTopic, setAiTopic] = useState('DNA Replication & Lac Operon');
  const [aiNotesText, setAiNotesText] = useState('');
  const [aiFileBase64, setAiFileBase64] = useState<string | undefined>(undefined);
  const [aiFileMime, setAiFileMime] = useState<string | undefined>(undefined);
  const [aiFileName, setAiFileName] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiDrafts, setAiDrafts] = useState<Omit<QuestionBankItem, 'id' | 'source' | 'status'>[]>([]);

  useEffect(() => {
    if (!currentUser || (currentUser.role !== 'teacher' && currentUser.role !== 'admin')) return;
    fetchTeacherStudents()
      .then((res) => setBranchRoster(res.students || []))
      .catch(() => {});
  }, [currentUser?.uid, currentUser?.role]);

  const setStudentStatus = (id: string, status: AttStatus) => {
    setAttendance((prev) => prev.map((s) => (s.id === id ? { ...s, status } : s)));
  };

  const presentCount = attendance.filter((s) => s.status === 'Present').length;
  const absentCount = attendance.filter((s) => s.status === 'Absent').length;
  const lateCount = attendance.filter((s) => s.status === 'Late').length;

  const handlePublishAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) {
      showToast('Enter announcement title and message.');
      return;
    }
    addAnnouncement({
      title: annTitle.trim(),
      target: annTarget,
      body: annBody.trim(),
      author: facultyName,
    });
    setAnnTitle('');
    setAnnBody('');
    showToast('Announcement published to Student Portal.');
  };

  return (
    <div className="min-h-screen bg-light-background text-light-on-background">
      {/* Top Teacher Header */}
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
                Sobhan &amp; Allalpatti Faculty Portal
              </p>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 font-label text-xs font-semibold">
            <button
              type="button"
              onClick={() => navigate('teacher')}
              className="px-3 py-2 rounded-md bg-light-primary text-light-on-primary cursor-pointer"
            >
              Workspace
            </button>
            <button
              type="button"
              onClick={() => navigate('teacher-analytics')}
              className="px-3 py-2 rounded-md text-light-on-surface hover:bg-light-surface-container cursor-pointer"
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
              alt={facultyName}
              className="w-9 h-9 rounded-full object-cover object-top border border-light-primary-container shrink-0"
              fallbackText={facultyName.slice(0, 2).toUpperCase()}
            />
            <div className="hidden sm:block text-left">
              <p className="font-title text-xs font-bold text-light-primary">{facultyName}</p>
              <p className="text-[11px] text-light-on-surface-variant">{facultySubtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="p-2 rounded-md border border-light-outline-variant text-light-on-surface-variant hover:text-light-primary cursor-pointer"
              title="Sign out"
            >
              <span className="material-symbols-outlined text-base">logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Quick Actions Bar */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-light-primary text-light-on-primary rounded-2xl p-6">
          <div>
            <span className="font-label text-xs uppercase tracking-wider text-dark-primary font-semibold">
              Faculty Control Center
            </span>
            <h1 className="font-display text-headline-md mt-1">Welcome, {facultyName}</h1>
            <p className="text-xs text-light-primary-container/90 mt-1">
              Next live session: Class 12 Bio-A (Human Circulatory System) at 04:00 PM IST.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => navigate('classroom')}
              className="px-4 py-2.5 rounded-lg bg-light-surface-container-lowest text-light-primary font-label text-xs font-bold hover:bg-light-primary-container transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">cast_for_education</span>
              <span>Start Live Class</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('library')}
              className="px-4 py-2.5 rounded-lg bg-light-on-primary/15 text-light-on-primary font-label text-xs font-semibold hover:bg-light-on-primary/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">upload_file</span>
              <span>Upload PDF Notes</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateTestModal(true)}
              className="px-4 py-2.5 rounded-lg bg-light-secondary text-light-on-secondary font-label text-xs font-semibold hover:opacity-95 transition-opacity inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">add_task</span>
              <span>Create Online Test</span>
            </button>
          </div>
        </section>

        {/* Assigned Batches */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            { name: 'Class 12 • Bio-A (Sobhan)', scholars: 48, time: '04:00 PM IST', avg: '94.2%' },
            { name: 'Class 11 • Bio-B (Allalpatti)', scholars: 42, time: '05:30 PM IST', avg: '91.8%' },
            { name: 'IGCSE Grade 10 (Global Online)', scholars: 24, time: '07:00 PM IST', avg: '97.4%' },
          ].map((batch) => {
            const active = selectedBatch === batch.name;
            return (
              <button
                key={batch.name}
                type="button"
                onClick={() => setSelectedBatch(batch.name)}
                className={`text-left rounded-xl p-5 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-light-primary-container/35 border-light-secondary'
                    : 'bg-light-surface-container-lowest border-light-outline-variant/60 hover:border-light-primary'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-xs text-light-secondary font-semibold">{batch.time}</span>
                  <span className="px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[11px] font-semibold tabular-nums">
                    {batch.avg} Att.
                  </span>
                </div>
                <h2 className="font-title text-base font-bold text-light-primary">{batch.name}</h2>
                <p className="text-xs text-light-on-surface-variant mt-1 tabular-nums">
                  {batch.scholars} Enrolled Scholars
                </p>
              </button>
            );
          })}
        </section>

        {/* Attendance Marking + Publish Announcement */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-title text-base font-bold text-light-primary">
                  Interactive Attendance Marking
                </h2>
                <p className="text-xs text-light-on-surface-variant">{selectedBatch}</p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container">
                  P: {presentCount}
                </span>
                <span className="px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container">
                  A: {absentCount}
                </span>
                <span className="px-2 py-0.5 rounded bg-warning-container text-on-warning-container">
                  L: {lateCount}
                </span>
              </div>
            </div>

            <div className="divide-y divide-light-outline-variant/40">
              {attendance.map((stu) => (
                <div key={stu.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-title text-sm font-bold text-light-primary">{stu.name}</p>
                    <p className="font-mono text-[11px] text-light-on-surface-variant">Roll #ERI-{stu.roll}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['Present', 'Absent', 'Late'] as AttStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStudentStatus(stu.id, st)}
                        className={`px-3 py-1 rounded-md font-label text-xs font-semibold border cursor-pointer ${
                          stu.status === st
                            ? st === 'Present'
                              ? 'bg-success text-on-success border-success'
                              : st === 'Absent'
                              ? 'bg-light-error text-light-on-error border-light-error'
                              : 'bg-warning text-on-warning border-warning'
                            : 'bg-light-surface border-light-outline-variant text-light-on-surface-variant'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => navigate('teacher-analytics')}
                className="text-xs font-label font-semibold text-light-secondary hover:underline cursor-pointer"
              >
                View Student Risk &amp; Engagement Analytics →
              </button>
              <button
                type="button"
                disabled={savingAtt}
                onClick={async () => {
                  if (!currentUser) return;
                  setSavingAtt(true);
                  try {
                    await saveAttendanceToFirestore({
                      batch: selectedBatch,
                      presentCount,
                      absentCount,
                      lateCount,
                      records: attendance,
                      markedByUid: currentUser.uid,
                    });
                    showToast(
                      `Attendance saved to Firestore for ${selectedBatch}: ${presentCount} P, ${absentCount} A, ${lateCount} L.`
                    );
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Unable to save attendance.');
                  } finally {
                    setSavingAtt(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary disabled:opacity-60 cursor-pointer"
              >
                {savingAtt ? 'Saving...' : 'Save Attendance to Firestore'}
              </button>
            </div>
          </section>

          <section className="lg:col-span-5 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-4">
            <h2 className="font-title text-base font-bold text-light-primary">Publish Class Announcement</h2>
            <form onSubmit={handlePublishAnnouncement} className="space-y-3">
              <div>
                <label className="block font-label text-xs font-semibold text-light-primary mb-1">Target Batch</label>
                <select
                  value={annTarget}
                  onChange={(e) => setAnnTarget(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                >
                  <option>Class 12 • Bio-A</option>
                  <option>Class 11 • Bio-B</option>
                  <option>IGCSE Grade 10 Global</option>
                  <option>All Science Batches</option>
                </select>
              </div>
              <div>
                <label className="block font-label text-xs font-semibold text-light-primary mb-1">
                  Announcement Headline
                </label>
                <input
                  type="text"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="e.g., Extra Doubt Session Tomorrow at 5 PM"
                  className="w-full h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                />
              </div>
              <div>
                <label className="block font-label text-xs font-semibold text-light-primary mb-1">Message Details</label>
                <textarea
                  rows={4}
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Write instructions for students and parents..."
                  className="w-full p-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary transition-colors cursor-pointer"
              >
                Publish Announcement
              </button>
            </form>

            {/* Quick Assignment Publisher */}
            <div className="pt-4 border-t border-light-outline-variant/50 space-y-2.5">
              <h3 className="font-title text-sm font-bold text-light-primary">
                Batch Assignments ({assignments.length})
              </h3>
              <div className="flex gap-2 text-xs">
                <input
                  type="text"
                  value={asgTitle}
                  onChange={(e) => setAsgTitle(e.target.value)}
                  placeholder="Homework / Lab Sheet title..."
                  className="flex-1 h-9 px-2.5 rounded-lg border border-light-outline-variant bg-light-surface"
                />
                <input
                  type="text"
                  value={asgDue}
                  onChange={(e) => setAsgDue(e.target.value)}
                  className="w-28 h-9 px-2 rounded-lg border border-light-outline-variant bg-light-surface"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!asgTitle.trim()) return;
                    await addAssignment({
                      title: asgTitle.trim(),
                      batch: selectedBatch,
                      subject: aiSubject,
                      dueDate: asgDue,
                    });
                    setAsgTitle('');
                    showToast('Assignment published to Firestore.');
                  }}
                  className="px-3 rounded-lg bg-light-secondary text-light-on-secondary font-semibold cursor-pointer"
                >
                  Assign
                </button>
              </div>
              {assignments.slice(0, 2).map((a) => (
                <div key={a.id} className="p-2 rounded bg-light-surface-container-low text-[11px] flex justify-between">
                  <span className="font-semibold text-light-primary">{a.title}</span>
                  <span className="font-mono text-light-secondary">Due {a.dueDate}</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Branch-Scoped Student Roster + Faculty Password Security */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-title text-base font-bold text-light-primary">
                  Assigned Branch Student Roster
                </h2>
                <p className="text-xs text-light-on-surface-variant">
                  Branch-scoped academic directory ({currentUser?.branchId || 'sobhan'}) • Zero credential exposure
                </p>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container font-mono text-[11px] font-bold">
                {branchRoster.length} Scholars
              </span>
            </div>
            {branchRoster.length === 0 ? (
              <p className="text-xs text-light-on-surface-variant">
                Students assigned to your branch will appear here once registered or admitted.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs">
                {branchRoster.slice(0, 12).map((stu, idx) => (
                  <div
                    key={stu.studentId || `${stu.fullName}-${idx}`}
                    className="p-2.5 rounded-lg bg-light-surface-container-low flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-light-primary">{stu.fullName}</p>
                      <p className="text-[11px] text-light-on-surface-variant">
                        {stu.classId} • {stu.batchId} • {stu.branchId}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-light-surface-container font-label text-[10px] font-semibold text-light-primary shrink-0">
                      {stu.admissionStatus}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="lg:col-span-6">
            <ChangePasswordCard />
          </div>
        </div>
      </main>

      {showCreateTestModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-light-surface-container-lowest p-6 space-y-4 shadow-xl my-8">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg text-light-primary">
                  Create CBT Test &amp; Gemini AI Question Generator
                </h3>
                <p className="text-[11px] text-light-on-surface-variant">
                  Upload a PDF/image or paste notes — review &amp; edit AI drafts before publishing to Firestore.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateTestModal(false)}
                className="p-1 text-light-outline hover:text-light-primary cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-semibold mb-1">Assessment Title</label>
                <input
                  type="text"
                  value={newTestTitle}
                  onChange={(e) => setNewTestTitle(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-light-outline-variant"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Subject</label>
                <select
                  value={aiSubject}
                  onChange={(e) => setAiSubject(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-light-outline-variant bg-light-surface"
                >
                  <option>Biology</option>
                  <option>Chemistry</option>
                  <option>Physics</option>
                  <option>Mathematics</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Chapter / Topic</label>
                <input
                  type="text"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-light-outline-variant"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Optional PDF / Diagram Upload (OCR + Parse)</label>
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setAiFileName(file.name);
                    setAiFileMime(file.type);
                    const reader = new FileReader();
                    reader.onload = () => {
                      const res = String(reader.result || '');
                      const base64 = res.includes(',') ? res.split(',')[1] : res;
                      setAiFileBase64(base64);
                    };
                    reader.readAsDataURL(file);
                  }}
                  className="w-full text-[11px]"
                />
                {aiFileName && <p className="text-[10px] text-success mt-1">Attached: {aiFileName}</p>}
              </div>
              <div>
                <label className="block font-semibold mb-1">Source Syllabus Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={aiNotesText}
                  onChange={(e) => setAiNotesText(e.target.value)}
                  placeholder="Paste key chapter excerpts..."
                  className="w-full p-2 rounded-lg border border-light-outline-variant text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={aiGenerating}
                onClick={async () => {
                  setAiGenerating(true);
                  try {
                    const generated = await generateQuestionsWithAI({
                      subject: aiSubject,
                      classLevel: 'Class 12',
                      topic: aiTopic,
                      curriculum: 'CBSE',
                      count: 4,
                      fileBase64: aiFileBase64,
                      fileMimeType: aiFileMime,
                      sourceNotes: aiNotesText,
                    });
                    setAiDrafts(generated);
                    showToast(`Gemini generated ${generated.length} draft questions for review.`);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'AI generation failed.');
                  } finally {
                    setAiGenerating(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-light-secondary text-light-on-secondary text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {aiGenerating ? 'Generating via Gemini...' : 'Generate Draft Questions with Gemini AI'}
              </button>
              <span className="text-[11px] text-light-on-surface-variant">
                {aiDrafts.length} draft(s) ready for teacher review
              </span>
            </div>

            {aiDrafts.length > 0 && (
              <div className="max-h-56 overflow-y-auto space-y-2 border rounded-lg p-3 bg-light-surface text-xs">
                {aiDrafts.map((q, idx) => (
                  <div key={idx} className="p-2.5 rounded bg-light-surface-container-lowest border space-y-1">
                    <div className="flex justify-between font-bold text-light-primary">
                      <span>
                        Q{idx + 1} ({q.type.toUpperCase()}) • {q.topic}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAiDrafts((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-light-error text-[10px] cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      type="text"
                      value={q.prompt}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, prompt: e.target.value } : item))
                        )
                      }
                      className="w-full px-2 py-1 border rounded text-xs"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateTestModal(false)}
                className="px-4 py-2 rounded-lg border border-light-outline-variant text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              {aiDrafts.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    for (const d of aiDrafts) {
                      await saveQuestion({
                        ...d,
                        subject: aiSubject,
                        classLevel: 'Class 12',
                        source: 'ai_generated',
                        status: 'approved',
                      });
                    }
                    setAiDrafts([]);
                    setShowCreateTestModal(false);
                    showToast(`Approved & saved ${aiDrafts.length} questions to Firestore Question Bank.`);
                    navigate('exam');
                  }}
                  className="px-4 py-2 rounded-lg bg-success text-on-success text-xs font-semibold cursor-pointer"
                >
                  Approve &amp; Publish to Question Bank
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowCreateTestModal(false);
                  showToast(`Opened "${newTestTitle}" in CBT Exam Portal.`);
                  navigate('exam');
                }}
                className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary text-xs font-semibold cursor-pointer"
              >
                Preview CBT Exam
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
