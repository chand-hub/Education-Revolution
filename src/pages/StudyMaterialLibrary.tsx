import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { StudyMaterialItem } from '../types';

export const StudyMaterialLibrary: React.FC = () => {
  const { navigate, studyMaterials, addStudyMaterial, showToast } = useApp();
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All Classes');
  const [subjectFilter, setSubjectFilter] = useState('All Subjects');
  const [typeFilter, setTypeFilter] = useState('All Types');
  const [sortBy, setSortBy] = useState<'Newest' | 'Title'>('Newest');
  const [previewItem, setPreviewItem] = useState<StudyMaterialItem | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);

  const [upTitle, setUpTitle] = useState('');
  const [upClass, setUpClass] = useState('Class 12');
  const [upSubject, setUpSubject] = useState('Biology');
  const [upType, setUpType] = useState<'PDF Notes' | 'JPG Diagram' | 'Worksheet'>('PDF Notes');

  const filtered = studyMaterials
    .filter((m) => {
      const q = search.toLowerCase();
      const matchQ =
        m.title.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.author.toLowerCase().includes(q);
      const matchC = classFilter === 'All Classes' || m.classLevel === classFilter;
      const matchS = subjectFilter === 'All Subjects' || m.subject === subjectFilter;
      const matchT = typeFilter === 'All Types' || m.type === typeFilter;
      return matchQ && matchC && matchS && matchT;
    })
    .sort((a, b) => (sortBy === 'Title' ? a.title.localeCompare(b.title) : 0));

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!upTitle.trim()) {
      showToast('Enter resource title before uploading.');
      return;
    }
    addStudyMaterial({
      title: upTitle.trim(),
      classLevel: upClass,
      subject: upSubject,
      type: upType,
      author: 'Dr. Rajeshwar Mishra',
      size: '2.4 MB',
      pages: upType === 'JPG Diagram' ? 'Diagram Plate' : '16 Pages',
      curriculum: 'Both',
      previewText: `Faculty-uploaded ${upType} for ${upClass} ${upSubject}. Includes key exam highlights and board diagrams.`,
    });
    setUpTitle('');
    setShowUploadModal(false);
    showToast('Study material uploaded to library.');
  };

  return (
    <div className="min-h-screen bg-light-background text-light-on-background">
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SafeImage
              src={IMAGES.logo}
              alt="ERI Logo"
              className="w-10 h-10 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
              fallbackText="ERI"
            />
            <div>
              <h1 className="font-display text-base sm:text-lg text-light-primary leading-tight">
                Study Material &amp; Notes Library
              </h1>
              <p className="text-[11px] text-light-on-surface-variant">
                PDF Notes, Diagram Plates &amp; Practice Worksheets (Classes 4–12 &amp; IGCSE)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="px-3.5 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">upload_file</span>
              <span>Upload PDF / JPG</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('student')}
              className="px-3 py-2 rounded-lg border border-light-outline-variant text-xs font-label font-semibold text-light-primary cursor-pointer"
            >
              Student Portal
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* 5-Control Filter Bar */}
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes, topics, faculty..."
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
            <option>IGCSE 10</option>
          </select>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
          >
            <option>All Subjects</option>
            <option>Biology</option>
            <option>Chemistry</option>
            <option>Physics</option>
            <option>Mathematics</option>
            <option>Science</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
          >
            <option>All Types</option>
            <option>PDF Notes</option>
            <option>JPG Diagram</option>
            <option>Worksheet</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'Newest' | 'Title')}
            className="h-10 px-3 rounded-lg border border-light-outline-variant bg-light-surface text-xs font-semibold"
          >
            <option value="Newest">Sort: Newest First</option>
            <option value="Title">Sort: Alphabetical</option>
          </select>
        </section>

        {/* Resource Cards Grid */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 p-5 flex flex-col justify-between gap-4 shadow-xs"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-label text-[11px] font-semibold ${
                      item.type === 'PDF Notes'
                        ? 'bg-light-primary-container text-light-on-primary-container'
                        : item.type === 'JPG Diagram'
                        ? 'bg-light-tertiary-container text-light-on-tertiary-container'
                        : 'bg-success-container text-on-success-container'
                    }`}
                  >
                    {item.type}
                  </span>
                  <span className="font-mono text-[11px] text-light-outline">
                    {item.size} • {item.pages}
                  </span>
                </div>
                <h2 className="font-title text-base font-bold text-light-primary">{item.title}</h2>
                <p className="text-xs text-light-on-surface-variant line-clamp-2">{item.previewText}</p>
                <div className="flex items-center justify-between text-[11px] text-light-on-surface-variant pt-1">
                  <span>
                    {item.classLevel} • {item.subject}
                  </span>
                  <span>{item.author}</span>
                </div>
              </div>

              <div className="flex gap-2 pt-3 border-t border-light-outline-variant/40">
                <button
                  type="button"
                  onClick={() => setPreviewItem(item)}
                  className="flex-1 py-2 rounded-lg border border-light-outline-variant font-label text-xs font-semibold text-light-primary hover:bg-light-surface-container cursor-pointer"
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => showToast(`Downloading "${item.title}" (${item.size})...`)}
                  className="flex-1 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-xs font-semibold hover:bg-light-secondary cursor-pointer"
                >
                  Download
                </button>
              </div>
            </article>
          ))}
        </section>
      </main>

      {/* Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-light-surface-container-lowest p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-label text-xs font-semibold text-light-secondary">
                  {previewItem.classLevel} • {previewItem.subject} • {previewItem.type}
                </span>
                <h3 className="font-display text-lg text-light-primary mt-0.5">{previewItem.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1 text-light-outline hover:text-light-primary cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="p-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/50 text-xs space-y-2">
              <p className="font-mono text-light-outline">
                Prepared by {previewItem.author} • {previewItem.date} • Curriculum: {previewItem.curriculum}
              </p>
              <p className="text-sm text-light-on-surface leading-relaxed">{previewItem.previewText}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="px-4 py-2 rounded-lg border border-light-outline-variant text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  showToast(`Downloaded ${previewItem.title}`);
                  setPreviewItem(null);
                }}
                className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary text-xs font-semibold cursor-pointer"
              >
                Download Resource
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-light-surface-container-lowest p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg text-light-primary">Upload Study Material</h3>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="p-1 text-light-outline hover:text-light-primary cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={handleUpload} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Material Title</label>
                <input
                  type="text"
                  value={upTitle}
                  onChange={(e) => setUpTitle(e.target.value)}
                  placeholder="e.g., Ch. 6: Electrochemistry Quick Formula PDF"
                  className="w-full h-10 px-3 rounded-lg border border-light-outline-variant"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={upClass}
                  onChange={(e) => setUpClass(e.target.value)}
                  className="h-10 px-2 rounded-lg border border-light-outline-variant"
                >
                  <option>Class 12</option>
                  <option>Class 11</option>
                  <option>Class 10</option>
                  <option>IGCSE 10</option>
                </select>
                <select
                  value={upSubject}
                  onChange={(e) => setUpSubject(e.target.value)}
                  className="h-10 px-2 rounded-lg border border-light-outline-variant"
                >
                  <option>Biology</option>
                  <option>Chemistry</option>
                  <option>Physics</option>
                  <option>Mathematics</option>
                </select>
                <select
                  value={upType}
                  onChange={(e) => setUpType(e.target.value as 'PDF Notes' | 'JPG Diagram' | 'Worksheet')}
                  className="h-10 px-2 rounded-lg border border-light-outline-variant"
                >
                  <option>PDF Notes</option>
                  <option>JPG Diagram</option>
                  <option>Worksheet</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2 rounded-lg border border-light-outline-variant font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary font-semibold cursor-pointer"
                >
                  Publish Material
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
