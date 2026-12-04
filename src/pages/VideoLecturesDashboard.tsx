import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES, INITIAL_VIDEOS } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { fetchAdaptiveRecommendations } from '../services/apiService';

type VideoViewTab = 'library' | 'player' | 'analytics';

export const VideoLecturesDashboard: React.FC = () => {
  const {
    navigate,
    currentUser,
    activeVideoId,
    setActiveVideoId,
    videoProgress,
    saveVideoProgress,
    examSessions,
    showToast,
  } = useApp();
  const [viewTab, setViewTab] = useState<VideoViewTab>('library');
  const [curriculum, setCurriculum] = useState<'All' | 'CBSE (Domestic)' | 'IGCSE (International)'>('All');
  const [classFilter, setClassFilter] = useState('All Classes');
  const [subjectFilter, setSubjectFilter] = useState('All Subjects');
  const [chapterFilter, setChapterFilter] = useState('All Chapters');
  const [search, setSearch] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Interactive Player & Practice State
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState('1.0x');
  const [practiceAnswer, setPracticeAnswer] = useState<number | null>(null);
  const [practiceNotes, setPracticeNotes] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [aiRecs, setAiRecs] = useState<Array<{ topic: string; reason: string; nextAction: string; priority: string }>>([]);
  const [aiRecBusy, setAiRecBusy] = useState(false);

  const activeVideo = INITIAL_VIDEOS.find((v) => v.id === activeVideoId) || INITIAL_VIDEOS[0];
  const savedActiveProg = videoProgress[activeVideo.id];

  useEffect(() => {
    setPracticeNotes(savedActiveProg?.notes || '');
  }, [activeVideo.id, savedActiveProg?.notes]);

  const chapters = Array.from(new Set(INITIAL_VIDEOS.map((v) => v.chapter)));

  const filteredVideos = INITIAL_VIDEOS.filter((v) => {
    const matchCur = curriculum === 'All' || v.curriculum === curriculum;
    const matchCls = classFilter === 'All Classes' || v.classLevel === classFilter;
    const matchSub = subjectFilter === 'All Subjects' || v.subject === subjectFilter;
    const matchChap = chapterFilter === 'All Chapters' || v.chapter === chapterFilter;
    const matchQ =
      v.title.toLowerCase().includes(search.toLowerCase()) ||
      v.faculty.toLowerCase().includes(search.toLowerCase()) ||
      v.chapter.toLowerCase().includes(search.toLowerCase());
    return matchCur && matchCls && matchSub && matchChap && matchQ;
  });

  const openPlayer = (id: string) => {
    setActiveVideoId(id);
    setViewTab('player');
    setPracticeAnswer(null);
  };

  const getVideoPct = (vId: string, fallbackPct: number) =>
    videoProgress[vId]?.progressPct ?? fallbackPct;

  const avgCompletion = Math.round(
    INITIAL_VIDEOS.reduce((acc, v) => acc + getVideoPct(v.id, v.progress), 0) / INITIAL_VIDEOS.length
  );

  const handleLoadAdaptiveRecs = async () => {
    setAiRecBusy(true);
    try {
      const weakTopics = Array.from(
        new Set(examSessions.flatMap((s) => s.weakTopics || []))
      );
      const summary = INITIAL_VIDEOS.map((v) => ({
        title: `${v.subject}: ${v.title}`,
        progressPct: getVideoPct(v.id, v.progress),
      }));
      const recs = await fetchAdaptiveRecommendations({
        studentName: currentUser?.displayName || 'ERI Scholar',
        curriculum: currentUser?.curriculum || curriculum,
        weakTopics: weakTopics.length > 0 ? weakTopics : ['Chemical Bonding', 'Cardiac Cycle'],
        videoProgressSummary: summary,
      });
      setAiRecs(recs);
      showToast('Personalized Gemini study recommendations updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate adaptive plan.');
    } finally {
      setAiRecBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-light-background text-light-on-background">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-light-primary text-light-on-primary flex flex-col justify-between transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="p-5 flex items-center gap-3 border-b border-light-on-primary/15">
            <SafeImage
              src={IMAGES.logo}
              alt="Education Revolution Institute Logo"
              className="w-10 h-10 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
              fallbackText="ERI"
            />
            <div>
              <p className="font-display text-sm leading-tight">ERI Video Lectures</p>
              <p className="text-[11px] text-light-primary-container/80">HD Recorded Studio</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {[
              { id: 'library', label: 'Video Lectures', icon: 'video_library' },
              { id: 'player', label: 'Watch & Practice', icon: 'play_circle' },
              { id: 'analytics', label: 'Learning Analytics', icon: 'insights' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setViewTab(item.id as VideoViewTab);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-label text-xs font-semibold cursor-pointer ${
                  viewTab === item.id
                    ? 'bg-light-secondary text-light-on-secondary'
                    : 'text-light-primary-container hover:bg-light-on-primary/10'
                }`}
              >
                <span className="material-symbols-outlined text-lg">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}

            <div className="pt-3 mt-3 border-t border-light-on-primary/15 space-y-1">
              <button
                type="button"
                onClick={() => navigate('science-lab')}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-label text-xs text-light-primary-container hover:bg-light-on-primary/10 cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg">science</span>
                <span>Virtual Science Lab</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('library')}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-label text-xs text-light-primary-container hover:bg-light-on-primary/10 cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg">menu_book</span>
                <span>Notes &amp; PDFs</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('student')}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-label text-xs text-light-primary-container hover:bg-light-on-primary/10 cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg">school</span>
                <span>Student Portal</span>
              </button>
            </div>
          </nav>
        </div>

        <div className="p-4 border-t border-light-on-primary/15">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="w-full py-2 rounded-lg bg-light-on-primary/10 hover:bg-light-on-primary/20 text-xs font-label font-semibold cursor-pointer"
          >
            Back to Public Site
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant/60 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="lg:hidden p-2 rounded-md border border-light-outline-variant text-light-primary cursor-pointer"
              aria-label="Toggle video sidebar"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <div>
              <h1 className="font-display text-lg text-light-primary">
                {viewTab === 'library'
                  ? 'ERI Video Lectures Dashboard'
                  : viewTab === 'player'
                  ? 'Interactive Video Player & Practice'
                  : 'Student Video Learning Analytics'}
              </h1>
              <p className="text-xs text-light-on-surface-variant">
                Classes 4–12 CBSE &amp; IGCSE • Recorded Smart Classroom Archive
              </p>
            </div>
          </div>

          <div className="flex gap-1.5 bg-light-surface-container p-1 rounded-lg">
            {(['All', 'CBSE (Domestic)', 'IGCSE (International)'] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCurriculum(cur)}
                className={`px-2.5 py-1 rounded-md font-label text-xs font-semibold cursor-pointer ${
                  curriculum === cur ? 'bg-light-primary text-light-on-primary' : 'text-light-on-surface-variant'
                }`}
              >
                {cur === 'All' ? 'All Tracks' : cur.split(' ')[0]}
              </button>
            ))}
          </div>
        </header>

        <main className="p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {viewTab === 'library' && (
            <>
              {/* Continue Watching + Overall Progress */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 rounded-xl bg-light-primary text-light-on-primary p-5 flex flex-col sm:flex-row gap-5 items-center">
                  <div className="relative w-full sm:w-56 h-36 rounded-lg overflow-hidden shrink-0 bg-dark-surface">
                    <SafeImage
                      src={INITIAL_VIDEOS[0].thumbnail}
                      alt="Chemical Bonding Lecture"
                      className="w-full h-full object-cover opacity-85"
                      fallbackText="Video"
                    />
                    <button
                      type="button"
                      onClick={() => openPlayer(INITIAL_VIDEOS[0].id)}
                      className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-light-surface-container-lowest text-light-primary flex items-center justify-center shadow-lg cursor-pointer"
                      aria-label="Resume video"
                    >
                      <span className="material-symbols-outlined text-2xl">play_arrow</span>
                    </button>
                  </div>
                  <div className="flex-1 space-y-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-light-on-primary/15 font-label text-[11px] font-semibold">
                      Continue Watching • {INITIAL_VIDEOS[0].watchedLabel}
                    </span>
                    <h2 className="font-display text-lg leading-snug">{INITIAL_VIDEOS[0].title}</h2>
                    <p className="text-xs text-light-primary-container">
                      {INITIAL_VIDEOS[0].faculty} • {INITIAL_VIDEOS[0].classLevel} {INITIAL_VIDEOS[0].subject}
                    </p>
                    <div className="h-2 rounded-full bg-light-on-primary/20 overflow-hidden">
                      <div className="h-full bg-dark-primary rounded-full" style={{ width: '50%' }} />
                    </div>
                    <button
                      type="button"
                      onClick={() => openPlayer(INITIAL_VIDEOS[0].id)}
                      className="px-4 py-2 rounded-lg bg-light-surface-container-lowest text-light-primary font-label text-xs font-bold hover:bg-light-primary-container cursor-pointer"
                    >
                      Resume Lecture &amp; Practice
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 flex flex-col justify-between gap-4">
                  <div>
                    <p className="font-label text-xs text-light-on-surface-variant">Overall Learning Progress</p>
                    <p className="font-display text-3xl text-light-primary tabular-nums mt-1">{avgCompletion}%</p>
                    <p className="text-xs text-success font-semibold mt-0.5">
                      {Object.keys(videoProgress).length} Synced in Firestore • {INITIAL_VIDEOS.length} Lectures
                    </p>
                  </div>
                  <div className="h-2.5 rounded-full bg-light-surface-container overflow-hidden">
                    <div className="h-full bg-success rounded-full" style={{ width: `${avgCompletion}%` }} />
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewTab('analytics')}
                    className="w-full py-2 rounded-lg border border-light-outline-variant font-label text-xs font-semibold text-light-primary hover:bg-light-surface-container cursor-pointer"
                  >
                    View Detailed Video Analytics &amp; AI Plan →
                  </button>
                </div>
              </section>

              {/* Hierarchical Filter Bar */}
              <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search lecture title, chapter, or faculty..."
                  className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                />
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
                >
                  <option>All Classes</option>
                  <option>Class 12</option>
                  <option>Class 11</option>
                  <option>Class 10</option>
                  <option>Class 8</option>
                </select>
                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
                >
                  <option>All Subjects</option>
                  <option>Chemistry</option>
                  <option>Biology</option>
                  <option>Mathematics</option>
                  <option>Physics</option>
                  <option>English</option>
                  <option>Social Science</option>
                </select>
                <select
                  value={chapterFilter}
                  onChange={(e) => setChapterFilter(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
                >
                  <option>All Chapters</option>
                  {chapters.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </section>

              {/* Lecture Cards Grid */}
              <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredVideos.map((v) => {
                  const pct = getVideoPct(v.id, v.progress);
                  const isBookmarked = Boolean(videoProgress[v.id]?.bookmarked);
                  return (
                    <article
                      key={v.id}
                      className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 overflow-hidden flex flex-col justify-between shadow-xs"
                    >
                      <div>
                        <div className="relative h-44 bg-dark-surface">
                          <SafeImage
                            src={v.thumbnail}
                            alt={v.title}
                            className="w-full h-full object-cover opacity-85"
                            fallbackText={v.subject}
                          />
                          <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white font-mono text-[11px]">
                            {v.duration}
                          </span>
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-[10px] font-semibold">
                            {v.classLevel} • {v.subject}
                          </span>
                          <button
                            type="button"
                            onClick={() => void saveVideoProgress(v.id, pct, !isBookmarked, videoProgress[v.id]?.notes)}
                            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                            title={isBookmarked ? 'Remove bookmark' : 'Bookmark lecture'}
                          >
                            <span className="material-symbols-outlined text-base">
                              {isBookmarked ? 'bookmark' : 'bookmark_border'}
                            </span>
                          </button>
                        </div>
                        <div className="p-4 space-y-2">
                          <h3 className="font-title text-sm font-bold text-light-primary leading-snug">{v.title}</h3>
                          <p className="text-xs text-light-on-surface-variant">
                            {v.faculty} • {v.chapter}
                          </p>
                          <div className="space-y-1 pt-1">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span>{pct === 100 ? 'Completed' : v.watchedLabel}</span>
                              <span>{pct}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-light-surface-container overflow-hidden">
                              <div
                                className={`h-full rounded-full ${pct === 100 ? 'bg-success' : 'bg-light-secondary'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="p-4 pt-0">
                        <button
                          type="button"
                          onClick={() => openPlayer(v.id)}
                          className="w-full py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary cursor-pointer"
                        >
                          Watch &amp; Practice
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            </>
          )}

          {viewTab === 'player' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-4">
                <div className="rounded-2xl bg-dark-surface overflow-hidden border border-light-outline-variant/40">
                  <div className="relative h-72 sm:h-96 flex items-center justify-center">
                    <SafeImage
                      src={activeVideo.thumbnail}
                      alt={activeVideo.title}
                      className="w-full h-full object-cover opacity-70"
                      fallbackText="HD Lecture Stream"
                    />
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      className="absolute w-16 h-16 rounded-full bg-light-primary/90 text-light-on-primary flex items-center justify-center shadow-xl hover:scale-105 transition-transform cursor-pointer"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                    >
                      <span className="material-symbols-outlined text-4xl">
                        {isPlaying ? 'pause' : 'play_arrow'}
                      </span>
                    </button>
                    <div className="absolute bottom-3 left-3 right-3 bg-black/75 rounded-lg px-3 py-2 flex items-center justify-between text-white text-xs">
                      <span className="font-mono">
                        {isPlaying ? 'Playing' : 'Paused'} • {activeVideo.watchedLabel}
                      </span>
                      <div className="flex gap-1.5">
                        {['0.75x', '1.0x', '1.5x', '2.0x'].map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => setPlaybackSpeed(spd)}
                            className={`px-2 py-0.5 rounded font-mono text-[11px] cursor-pointer ${
                              playbackSpeed === spd ? 'bg-light-secondary' : 'bg-white/15'
                            }`}
                          >
                            {spd}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg text-light-primary">{activeVideo.title}</h2>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await saveVideoProgress(
                            activeVideo.id,
                            100,
                            Boolean(savedActiveProg?.bookmarked),
                            practiceNotes
                          );
                          showToast('Lecture marked 100% completed in Firestore.');
                        }}
                        className="px-3 py-1 rounded-md bg-success text-on-success text-xs font-semibold cursor-pointer"
                      >
                        Mark Complete (100%)
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewTab('library')}
                        className="text-xs font-label font-semibold text-light-secondary hover:underline cursor-pointer"
                      >
                        ← All Lectures
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-light-on-surface-variant">
                    {activeVideo.faculty} • {activeVideo.classLevel} • {activeVideo.chapter} • Progress:{' '}
                    <strong>{getVideoPct(activeVideo.id, activeVideo.progress)}%</strong>
                  </p>
                  <div className="p-3.5 rounded-lg bg-light-surface-container-low text-xs space-y-1.5">
                    <p className="font-bold text-light-primary">Key Lecture Summary</p>
                    <p className="text-light-on-surface">{activeVideo.notesSummary}</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-light-on-surface-variant pt-1">
                      {activeVideo.objectives.map((o) => (
                        <li key={o}>{o}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {/* Right Practice Checkpoint */}
              <aside className="lg:col-span-4 space-y-4">
                <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
                  <h3 className="font-title text-sm font-bold text-light-primary">Post-Lecture Practice Checkpoint</h3>
                  <p className="text-xs text-light-on-surface">
                    Verify concept mastery for <strong>{activeVideo.chapter}</strong>:
                  </p>
                  <div className="space-y-2 text-xs">
                    {[
                      'Concept verified with numerical / structural proof',
                      'Requires 3D Visual Lab simulation follow-up',
                      'Schedule doubt slot with faculty',
                    ].map((opt, idx) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setPracticeAnswer(idx);
                          void saveVideoProgress(
                            activeVideo.id,
                            Math.max(getVideoPct(activeVideo.id, activeVideo.progress), 85),
                            Boolean(savedActiveProg?.bookmarked),
                            practiceNotes
                          );
                          showToast('Practice checkpoint response saved to Firestore.');
                        }}
                        className={`w-full text-left p-2.5 rounded-lg border cursor-pointer ${
                          practiceAnswer === idx
                            ? 'bg-success-container text-on-success-container border-success/40 font-semibold'
                            : 'bg-light-surface border-light-outline-variant'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
                  <h3 className="font-title text-sm font-bold text-light-primary">Timestamped Revision Notes</h3>
                  <textarea
                    rows={4}
                    value={practiceNotes}
                    onChange={(e) => setPracticeNotes(e.target.value)}
                    placeholder="Add personal revision notes for this lecture..."
                    className="w-full p-2.5 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={async () => {
                      setSavingNote(true);
                      try {
                        await saveVideoProgress(
                          activeVideo.id,
                          getVideoPct(activeVideo.id, activeVideo.progress),
                          Boolean(savedActiveProg?.bookmarked),
                          practiceNotes
                        );
                        showToast('Revision notes persisted to your student profile.');
                      } finally {
                        setSavingNote(false);
                      }
                    }}
                    className="w-full py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    {savingNote ? 'Saving Note...' : 'Save Timestamp Note'}
                  </button>
                </div>
              </aside>
            </div>
          )}

          {viewTab === 'analytics' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
                  <p className="font-label text-xs text-light-on-surface-variant">Synced Lecture Progress</p>
                  <p className="font-display text-2xl text-light-primary tabular-nums mt-1">{avgCompletion}%</p>
                </div>
                <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
                  <p className="font-label text-xs text-light-on-surface-variant">Bookmarked Lectures</p>
                  <p className="font-display text-2xl text-success tabular-nums mt-1">
                    {Object.values(videoProgress).filter((p) => p.bookmarked).length}
                  </p>
                </div>
                <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4">
                  <p className="font-label text-xs text-light-on-surface-variant">Completed CBT Attempts</p>
                  <p className="font-display text-2xl text-light-secondary tabular-nums mt-1">{examSessions.length}</p>
                </div>
              </div>

              {/* Adaptive Learning Engine */}
              <div className="rounded-xl bg-light-tertiary-container/35 border border-light-tertiary/30 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-title text-base font-bold text-light-primary">
                      Adaptive Learning Path (Gemini AI Study Coach)
                    </h2>
                    <p className="text-xs text-light-on-surface-variant">
                      Generates personalized focus topics from your Firestore video progress &amp; CBT performance.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiRecBusy}
                    onClick={handleLoadAdaptiveRecs}
                    className="px-4 py-2 rounded-lg bg-light-tertiary text-light-on-tertiary font-label text-xs font-bold disabled:opacity-60 cursor-pointer"
                  >
                    {aiRecBusy ? 'Analyzing Progress...' : 'Generate AI Study Plan'}
                  </button>
                </div>

                {aiRecs.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {aiRecs.map((rec, i) => (
                      <div key={i} className="p-3.5 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-light-primary">{rec.topic}</span>
                          <span className="px-2 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-[10px] font-bold uppercase">
                            {rec.priority}
                          </span>
                        </div>
                        <p className="text-light-on-surface-variant">{rec.reason}</p>
                        <p className="font-semibold text-light-secondary">{rec.nextAction}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-3">
                <h2 className="font-title text-base font-bold text-light-primary">Subject-Wise Completion Breakdown</h2>
                {INITIAL_VIDEOS.map((v) => {
                  const pct = getVideoPct(v.id, v.progress);
                  return (
                    <div key={v.id} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold">
                        <span>
                          {v.subject}: {v.title}
                        </span>
                        <span className="font-mono">{pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-light-surface-container overflow-hidden">
                        <div className="h-full bg-light-primary rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
