import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';

export const VirtualScienceLabDashboard: React.FC = () => {
  const {
    navigate,
    simulations,
    addSimulation,
    toggleSimulationEnabled,
    toggleSimulationPublished,
    launchSimulation,
    activeLabSubject,
    setActiveLabSubject,
    showToast,
  } = useApp();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [curriculumFilter, setCurriculumFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [difficultyFilter, setDifficultyFilter] = useState('All');
  const [showRegisterForm, setShowRegisterForm] = useState(false);

  // Add simulation form
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState<'Physics' | 'Chemistry' | 'Biology'>('Physics');
  const [newClassRange, setNewClassRange] = useState('Class 9–12');
  const [newMode, setNewMode] = useState<'3D' | '2D'>('3D');

  const filtered = simulations.filter((s) => {
    const matchSub = activeLabSubject === 'All' || s.subject === activeLabSubject;
    const matchCur = curriculumFilter === 'All' || s.curriculum === curriculumFilter;
    const matchMode = modeFilter === 'All' || s.mode === modeFilter;
    const matchDiff = difficultyFilter === 'All' || s.difficulty === difficultyFilter;
    const matchQ =
      s.title.toLowerCase().includes(search.toLowerCase()) ||
      s.description.toLowerCase().includes(search.toLowerCase());
    return matchSub && matchCur && matchMode && matchDiff && matchQ;
  });

  const handleRegisterSim = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      showToast('Enter simulation title.');
      return;
    }
    addSimulation({
      title: newTitle.trim(),
      subject: newSubject,
      classRange: newClassRange,
      curriculum: 'All',
      difficulty: 'Intermediate',
      mode: newMode,
      enabled: true,
      published: true,
      duration: '15 min',
      description: `Custom faculty-registered ${newMode} ${newSubject} simulation for ${newClassRange}.`,
      formula: newSubject === 'Physics' ? 'E = h·ν' : newSubject === 'Chemistry' ? 'PV = nRT' : 'ATP ↔ ADP + Pi',
      simPreset: newSubject === 'Physics' ? 'solenoid' : newSubject === 'Chemistry' ? 'h2o' : 'cell',
    });
    setNewTitle('');
    setShowRegisterForm(false);
    showToast('New virtual simulation registered in catalog.');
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
              alt="ERI Logo"
              className="w-10 h-10 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
              fallbackText="ERI"
            />
            <div>
              <p className="font-display text-sm leading-tight">ERI Virtual Science Lab</p>
              <p className="text-[11px] text-light-primary-container/80">2D &amp; 3D Interactive STEM</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {(
              [
                { id: 'All', label: 'Lab Dashboard', icon: 'science' },
                { id: 'Physics', label: 'Physics Lab', icon: 'bolt' },
                { id: 'Chemistry', label: 'Chemistry Lab', icon: 'biotech' },
                { id: 'Biology', label: 'Biology Lab', icon: 'genetics' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveLabSubject(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-label text-xs font-semibold cursor-pointer ${
                  activeLabSubject === item.id
                    ? 'bg-light-secondary text-light-on-secondary'
                    : 'text-light-primary-container hover:bg-light-on-primary/10'
                }`}
              >
                <span className="material-symbols-outlined text-lg">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => navigate('sim-player')}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-label text-xs font-semibold text-light-primary-container hover:bg-light-on-primary/10 cursor-pointer"
            >
              <span className="material-symbols-outlined text-lg">view_in_ar</span>
              <span>3D Simulation Player</span>
            </button>

            <div className="pt-3 mt-3 border-t border-light-on-primary/15 space-y-1">
              <button
                type="button"
                onClick={() => navigate('classroom')}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-label text-xs text-light-primary-container hover:bg-light-on-primary/10 cursor-pointer"
              >
                <span className="material-symbols-outlined text-lg">cast_for_education</span>
                <span>Live Classroom</span>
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
            onClick={() => navigate('admin')}
            className="w-full py-2 rounded-lg bg-light-on-primary/10 hover:bg-light-on-primary/20 text-xs font-label font-semibold cursor-pointer"
          >
            Admin ERP Home
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant/60 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="lg:hidden p-2 rounded-md border border-light-outline-variant text-light-primary cursor-pointer"
              aria-label="Toggle science lab sidebar"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <div>
              <h1 className="font-display text-lg text-light-primary">
                Virtual Science Laboratory {activeLabSubject !== 'All' ? `— ${activeLabSubject} Wing` : ''}
              </h1>
              <p className="text-xs text-light-on-surface-variant">
                Classes 4–12 CBSE &amp; IGCSE • Interactive Canvas 3D &amp; 2D Physics, Chemistry &amp; Biology
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('sim-player')}
            className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary cursor-pointer"
          >
            Open 3D Simulation Player
          </button>
        </header>

        <main className="p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* Curriculum Strip + 3 Category Cards */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                sub: 'Physics' as const,
                count: simulations.filter((s) => s.subject === 'Physics').length,
                desc: 'Electromagnetism, Ray Optics, Circuits & Mechanics Simulations',
                color: 'bg-light-primary-container text-light-on-primary-container',
                icon: 'bolt',
              },
              {
                sub: 'Chemistry' as const,
                count: simulations.filter((s) => s.subject === 'Chemistry').length,
                desc: 'Polar Covalent H₂O, Bohr Orbitals, Titration & VSEPR Models',
                color: 'bg-light-secondary-container text-light-on-secondary-container',
                icon: 'biotech',
              },
              {
                sub: 'Biology' as const,
                count: simulations.filter((s) => s.subject === 'Biology').length,
                desc: '3D Eukaryotic Cell, Human Heart Circulation, DNA & Photosynthesis',
                color: 'bg-light-tertiary-container text-light-on-tertiary-container',
                icon: 'genetics',
              },
            ].map((cat) => (
              <button
                key={cat.sub}
                type="button"
                onClick={() => setActiveLabSubject(activeLabSubject === cat.sub ? 'All' : cat.sub)}
                className={`text-left rounded-xl p-5 border transition-colors cursor-pointer ${
                  activeLabSubject === cat.sub
                    ? 'bg-light-primary text-light-on-primary border-light-primary'
                    : 'bg-light-surface-container-lowest border-light-outline-variant/60 hover:border-light-secondary'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-label text-[11px] font-semibold ${
                      activeLabSubject === cat.sub ? 'bg-light-on-primary/20 text-white' : cat.color
                    }`}
                  >
                    {cat.sub} Lab
                  </span>
                  <span className="font-mono text-xs font-bold">{cat.count} Modules</span>
                </div>
                <p className="text-xs opacity-90">{cat.desc}</p>
              </button>
            ))}
          </section>

          {/* Filter Bar */}
          <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search simulations..."
              className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs"
            />
            <select
              value={curriculumFilter}
              onChange={(e) => setCurriculumFilter(e.target.value)}
              className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              <option value="All">All Curricula</option>
              <option value="CBSE">CBSE</option>
              <option value="IGCSE">IGCSE</option>
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              <option value="All">All Modes (2D / 3D)</option>
              <option value="3D">3D Interactive</option>
              <option value="2D">2D Workbench</option>
              <option value="Planned">Planned</option>
            </select>
            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
            >
              <option value="All">All Difficulties</option>
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </section>

          {/* Simulation Catalog Grid */}
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((sim) => (
              <article
                key={sim.id}
                className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 flex flex-col justify-between gap-4 shadow-xs"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container font-label text-[11px] font-semibold">
                      {sim.subject} • {sim.mode}
                    </span>
                    <span className="font-mono text-[11px] text-light-outline">
                      {sim.classRange} • {sim.duration}
                    </span>
                  </div>
                  <h2 className="font-title text-base font-bold text-light-primary">{sim.title}</h2>
                  <p className="text-xs text-light-on-surface-variant">{sim.description}</p>
                  <p className="font-mono text-xs font-semibold text-light-secondary">{sim.formula}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-light-outline-variant/40">
                  <span
                    className={`px-2 py-0.5 rounded font-label text-[10px] font-semibold ${
                      sim.enabled && sim.published
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-warning-container text-on-warning-container'
                    }`}
                  >
                    {sim.enabled ? (sim.published ? 'Published' : 'Draft') : 'Disabled'}
                  </span>
                  <button
                    type="button"
                    disabled={!sim.enabled}
                    onClick={() => launchSimulation(sim.id)}
                    className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary disabled:opacity-40 cursor-pointer"
                  >
                    Launch Lab →
                  </button>
                </div>
              </article>
            ))}
          </section>

          {/* Unified Lab Administration & Control Panel */}
          <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg text-light-primary">
                  Unified Lab Administration &amp; Control Panel
                </h2>
                <p className="text-xs text-light-on-surface-variant">
                  Monitor lab utilization, register new simulations, and toggle availability across branches.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterForm((v) => !v)}
                className="px-4 py-2 rounded-lg bg-light-secondary text-light-on-secondary font-label text-xs font-semibold cursor-pointer"
              >
                {showRegisterForm ? 'Close Form' : '+ Register New Virtual Simulation'}
              </button>
            </div>

            {showRegisterForm && (
              <form
                onSubmit={handleRegisterSim}
                className="p-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs items-end"
              >
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Simulation Title</label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g., Electromagnetic Induction Faraday Coil"
                    className="w-full h-9 px-3 rounded border border-light-outline-variant bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Subject</label>
                  <select
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value as 'Physics' | 'Chemistry' | 'Biology')}
                    className="w-full h-9 px-2 rounded border border-light-outline-variant bg-white"
                  >
                    <option>Physics</option>
                    <option>Chemistry</option>
                    <option>Biology</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Class Range / Mode</label>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={newClassRange}
                      onChange={(e) => setNewClassRange(e.target.value)}
                      className="w-2/3 h-9 px-2 rounded border border-light-outline-variant bg-white"
                    />
                    <select
                      value={newMode}
                      onChange={(e) => setNewMode(e.target.value as '3D' | '2D')}
                      className="w-1/3 h-9 px-1 rounded border border-light-outline-variant bg-white"
                    >
                      <option>3D</option>
                      <option>2D</option>
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  className="h-9 rounded bg-light-primary text-light-on-primary font-semibold cursor-pointer"
                >
                  Add Module
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-light-on-surface-variant">
                    <th className="py-2 pr-3">Simulation Module</th>
                    <th className="py-2 pr-3">Subject</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3">Engine Status</th>
                    <th className="py-2 text-right">Publish State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {simulations.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-bold text-light-primary">{s.title}</td>
                      <td className="py-2.5 pr-3">{s.subject}</td>
                      <td className="py-2.5 pr-3 font-mono">{s.mode}</td>
                      <td className="py-2.5 pr-3">
                        <button
                          type="button"
                          onClick={() => toggleSimulationEnabled(s.id)}
                          className={`px-2.5 py-0.5 rounded font-semibold cursor-pointer ${
                            s.enabled
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-light-error-container text-light-on-error-container'
                          }`}
                        >
                          {s.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSimulationPublished(s.id)}
                          className={`px-2.5 py-0.5 rounded font-semibold cursor-pointer ${
                            s.published
                              ? 'bg-light-primary-container text-light-on-primary-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {s.published ? 'Published' : 'Draft'}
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
    </div>
  );
};
