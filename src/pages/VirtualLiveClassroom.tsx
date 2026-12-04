import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { sendLiveClassroomMessage, subscribeLiveMessages } from '../services/dbService';
import { fetchLiveKitToken } from '../services/apiService';

type StemMode = 'biology' | 'atomic' | 'math' | 'newton' | 'lab';
type BioModule = 'cell' | 'circulatory' | 'respiratory' | 'digestive';
type BoardStyle = 'white' | 'graph' | 'lined' | 'black';
type DrawTool = 'pen' | 'highlighter' | 'eraser' | 'pointer';

export const VirtualLiveClassroom: React.FC = () => {
  const { navigate, currentUser, integrationStatus, authCapabilities, showToast } = useApp();
  const [livekitRoomState, setLivekitRoomState] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [livekitRoleLabel, setLivekitRoleLabel] = useState<string | null>(null);
  const isLivekitReady = Boolean(integrationStatus?.livekitConfigured || authCapabilities?.livekitEnabled);

  // Meeting controls
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(2538); // 00:42:18

  // STEM Studio Mode
  const [stemMode, setStemMode] = useState<StemMode>('biology');
  const [bioMod, setBioMod] = useState<BioModule>('cell');
  const [bioRotate, setBioRotate] = useState(0);
  const [atomicModel, setAtomicModel] = useState<'bohr' | 'rutherford'>('bohr');
  const [bondMol, setBondMol] = useState<'h2o' | 'co2'>('h2o');
  const [mathFormula, setMathFormula] = useState('y = 2·sin(x) + cos(2x)');
  const [forceN, setForceN] = useState(24);
  const [massKg, setMassKg] = useState(6);
  const [labControl, setLabControl] = useState<'Teacher' | 'Student Interactive'>('Teacher');

  // Board & Drawing
  const [boardStyle, setBoardStyle] = useState<BoardStyle>('white');
  const [drawTool, setDrawTool] = useState<DrawTool>('pen');
  const [inkColor, setInkColor] = useState('#1D4ED8');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  // Real-time Firestore Classroom Chat
  const [chatMessages, setChatMessages] = useState<Array<{ id?: string; sender: string; text: string }>>([
    { sender: 'Dr. Rajeshwar Mishra', text: 'Class 12 Bio-A: Rotate the 3D Cell diagram and annotate Mitochondria.' },
  ]);
  const [chatInput, setChatInput] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!currentUser?.emailVerified) return;
    const unsub = subscribeLiveMessages('global-bio-a', (docs) => {
      if (docs.length > 0) setChatMessages(docs);
    });
    return () => unsub();
  }, [currentUser]);

  const formatTimer = (sec: number) => {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  // Freehand canvas drawing handlers
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawTool === 'pointer') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    isDrawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || drawTool === 'pointer') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    if (drawTool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 18;
    } else if (drawTool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `${inkColor}55`;
      ctx.lineWidth = 14;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 3;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const clearBoardInk = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    showToast('Whiteboard annotations cleared.');
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !currentUser) return;
    const text = chatInput.trim();
    setChatInput('');
    try {
      await sendLiveClassroomMessage('global-bio-a', currentUser.uid, currentUser.displayName, text);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to post classroom chat message.');
    }
  };

  const accel = (forceN / massKg).toFixed(2);

  const boardBgStyle: React.CSSProperties =
    boardStyle === 'graph'
      ? {
          backgroundImage:
            'linear-gradient(to right, rgba(29,78,216,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(29,78,216,0.08) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }
      : boardStyle === 'lined'
      ? {
          backgroundImage: 'linear-gradient(to bottom, rgba(15,41,74,0.1) 1px, transparent 1px)',
          backgroundSize: '100% 24px',
        }
      : {};

  return (
    <div className="min-h-screen bg-dark-background text-dark-on-background flex flex-col">
      {/* Studio Header */}
      <header className="bg-light-primary text-light-on-primary px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-light-on-primary/15">
        <div className="flex items-center gap-3">
          <SafeImage
            src={IMAGES.logo}
            alt="ERI Logo"
            className="w-9 h-9 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
            fallbackText="ERI"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-sm sm:text-base">Virtual Live Classroom Studio</h1>
              <span className="px-2 py-0.5 rounded bg-light-error text-light-on-error font-mono text-[10px] font-bold">
                REC {formatTimer(elapsedSec)}
              </span>
              <span className="px-2 py-0.5 rounded bg-light-on-primary/15 font-mono text-[10px]">
                {livekitRoomState === 'connected'
                  ? `LiveKit Active (${livekitRoleLabel || 'Room Ready'})`
                  : isLivekitReady
                  ? 'WebRTC SFU Ready'
                  : 'Firestore Sync • LiveKit SFU Pending'}
              </span>
            </div>
            <p className="text-[11px] text-light-primary-container/80">
              Class 12 Bio-A &amp; IGCSE Combined • Dr. Rajeshwar Mishra
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={livekitRoomState === 'connecting'}
            onClick={async () => {
              setLivekitRoomState('connecting');
              try {
                const res = await fetchLiveKitToken('eri-live-classroom');
                setLivekitRoomState('connected');
                setLivekitRoleLabel(res.canPublish ? 'Host Publish' : 'Student View');
                showToast(`LiveKit room token issued for ${res.roomName} (${res.canPublish ? 'Host' : 'Viewer'}).`);
              } catch (err) {
                setLivekitRoomState('idle');
                showToast(err instanceof Error ? err.message : 'LiveKit WebRTC credentials not configured.');
              }
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-label font-semibold flex items-center gap-1 cursor-pointer ${
              livekitRoomState === 'connected'
                ? 'bg-success text-on-success'
                : 'bg-light-on-primary/15 hover:bg-light-on-primary/25'
            }`}
          >
            <span className="material-symbols-outlined text-base">podcasts</span>
            <span className="hidden sm:inline">
              {livekitRoomState === 'connecting'
                ? 'Connecting...'
                : livekitRoomState === 'connected'
                ? 'LiveKit Connected'
                : 'Connect LiveKit'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMicOn((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-label font-semibold flex items-center gap-1 cursor-pointer ${
              micOn ? 'bg-light-on-primary/15' : 'bg-light-error text-light-on-error'
            }`}
          >
            <span className="material-symbols-outlined text-base">{micOn ? 'mic' : 'mic_off'}</span>
            <span className="hidden sm:inline">{micOn ? 'Mic On' : 'Muted'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCamOn((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-label font-semibold flex items-center gap-1 cursor-pointer ${
              camOn ? 'bg-light-on-primary/15' : 'bg-light-error text-light-on-error'
            }`}
          >
            <span className="material-symbols-outlined text-base">{camOn ? 'videocam' : 'videocam_off'}</span>
            <span className="hidden sm:inline">{camOn ? 'Cam On' : 'Cam Off'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSharing((v) => !v);
              showToast(!sharing ? 'Screen share started.' : 'Screen share stopped.');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-label font-semibold flex items-center gap-1 cursor-pointer ${
              sharing ? 'bg-success text-on-success' : 'bg-light-on-primary/15'
            }`}
          >
            <span className="material-symbols-outlined text-base">screen_share</span>
            <span className="hidden sm:inline">{sharing ? 'Sharing' : 'Share'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setHandRaised((v) => !v);
              if (!handRaised) showToast('Hand raised for live Q&A.');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-label font-semibold flex items-center gap-1 cursor-pointer ${
              handRaised ? 'bg-warning text-on-warning' : 'bg-light-on-primary/15'
            }`}
          >
            <span className="material-symbols-outlined text-base">front_hand</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('teacher')}
            className="px-3.5 py-1.5 rounded-lg bg-light-error text-light-on-error text-xs font-label font-bold cursor-pointer"
          >
            End Class
          </button>
        </div>
      </header>

      {/* Main 3-Zone Studio */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3">
        {/* Left Drawing Tool Rail */}
        <aside className="lg:col-span-1 bg-dark-surface-container rounded-xl p-2 flex lg:flex-col items-center justify-between gap-2">
          <div className="flex lg:flex-col gap-1.5">
            {[
              { id: 'pointer', icon: 'arrow_selector_tool', label: 'Interact' },
              { id: 'pen', icon: 'edit', label: 'Pen' },
              { id: 'highlighter', icon: 'ink_highlighter', label: 'Highlight' },
              { id: 'eraser', icon: 'ink_eraser', label: 'Eraser' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDrawTool(t.id as DrawTool)}
                title={t.label}
                className={`w-10 h-10 rounded-lg flex items-center justify-center cursor-pointer ${
                  drawTool === t.id
                    ? 'bg-light-secondary text-light-on-secondary'
                    : 'bg-dark-surface-container-high text-dark-on-surface hover:bg-dark-primary-container'
                }`}
              >
                <span className="material-symbols-outlined text-lg">{t.icon}</span>
              </button>
            ))}
          </div>

          <div className="flex lg:flex-col gap-1.5">
            {['#0F294A', '#1D4ED8', '#BA1A1A', '#15803D'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setInkColor(c);
                  if (drawTool === 'pointer' || drawTool === 'eraser') setDrawTool('pen');
                }}
                aria-label={`Color ${c}`}
                className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                  inkColor === c ? 'border-white scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={clearBoardInk}
            title="Clear Ink"
            className="w-10 h-10 rounded-lg bg-light-error/80 text-white flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-lg">delete_sweep</span>
          </button>
        </aside>

        {/* Center Whiteboard & STEM Modeling Canvas */}
        <section className="lg:col-span-8 flex flex-col gap-3">
          {/* Mode Tabs & Board Surface Switcher */}
          <div className="bg-dark-surface-container rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'biology', label: 'Biology Diagrams' },
                { id: 'atomic', label: 'Atomic & Bonding Lab' },
                { id: 'math', label: 'Math & Geometry' },
                { id: 'newton', label: "Newton's Laws Sim" },
                { id: 'lab', label: 'Science Lab' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setStemMode(m.id as StemMode)}
                  className={`px-3 py-1.5 rounded-lg font-label text-xs font-semibold cursor-pointer ${
                    stemMode === m.id
                      ? 'bg-light-secondary text-light-on-secondary'
                      : 'bg-dark-surface-container-high text-dark-on-surface hover:bg-dark-primary-container'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              {(['white', 'graph', 'lined', 'black'] as BoardStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setBoardStyle(st)}
                  className={`px-2.5 py-1 rounded text-[11px] font-label capitalize cursor-pointer ${
                    boardStyle === st
                      ? 'bg-dark-primary text-dark-on-primary font-bold'
                      : 'bg-dark-surface-container-high text-dark-on-surface'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Board */}
          <div
            style={boardBgStyle}
            className={`relative flex-1 rounded-xl p-5 flex flex-col justify-between gap-4 border border-light-outline-variant/40 min-h-[430px] overflow-hidden ${
              boardStyle === 'black'
                ? 'bg-dark-surface-container-lowest text-dark-on-surface'
                : 'bg-light-surface-container-lowest text-light-on-surface'
            }`}
          >
            {/* Drawing Canvas Overlay */}
            <canvas
              ref={canvasRef}
              width={900}
              height={460}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className={`absolute inset-0 w-full h-full z-10 ${
                drawTool === 'pointer' ? 'pointer-events-none' : 'cursor-crosshair'
              }`}
            />

            {/* STEM Mode Content */}
            {stemMode === 'biology' && (
              <div className="relative z-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg">
                      {bioMod === 'circulatory'
                        ? 'Circulatory System — Human Heart'
                        : bioMod === 'respiratory'
                        ? 'Respiratory System — Lungs & Alveoli'
                        : bioMod === 'digestive'
                        ? 'Digestive System — GI Tract & Enzymes'
                        : '3D Cell Structure & Organelles'}
                    </h2>
                    <p className="text-xs opacity-80">
                      {bioMod === 'circulatory'
                        ? 'Right Atrium receives deoxygenated blood; Left Ventricle pumps via Aorta.'
                        : bioMod === 'respiratory'
                        ? 'Diaphragm contraction lowers pressure; O₂/CO₂ diffuse across alveolar walls.'
                        : bioMod === 'digestive'
                        ? 'Amylase, Pepsin (pH 1.5), and Villi absorption along the GI tract.'
                        : 'ATP synthesis (Mitochondria) & protein packaging (Golgi Apparatus).'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span>Rotate: {bioRotate}°</span>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      value={bioRotate}
                      onChange={(e) => setBioRotate(Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-4 flex flex-col gap-2">
                    {[
                      { id: 'cell', label: '3D Cell & Organelles' },
                      { id: 'circulatory', label: 'Human Heart (72 BPM)' },
                      { id: 'respiratory', label: 'Lungs & Alveoli' },
                      { id: 'digestive', label: 'Digestive GI Tract' },
                    ].map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBioMod(b.id as BioModule)}
                        className={`p-2.5 rounded-lg border text-left font-label text-xs font-semibold cursor-pointer ${
                          bioMod === b.id
                            ? 'bg-light-secondary text-light-on-secondary border-light-secondary'
                            : 'bg-light-surface-container-low text-light-primary border-light-outline-variant'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>

                  <div className="md:col-span-8 bg-dark-surface-container rounded-xl p-4 flex items-center justify-center">
                    <svg
                      viewBox="0 0 280 155"
                      className="w-full max-w-md h-52 transition-transform"
                      style={{ transform: `rotate(${bioRotate}deg)` }}
                    >
                      {bioMod === 'circulatory' && (
                        <>
                          <path
                            d="M140 135 C90 112 70 80 78 52 C86 30 118 32 140 52 C162 32 194 30 202 52 C210 80 190 112 140 135 Z"
                            fill="#BA1A1A"
                            stroke="#FFFFFF"
                            strokeWidth="2"
                          />
                          <line x1="140" y1="54" x2="140" y2="130" stroke="#FFFFFF" strokeWidth="2" strokeDasharray="4 3" />
                          <text x="108" y="82" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="600">
                            RA / RV
                          </text>
                          <text x="172" y="82" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="600">
                            LA / LV
                          </text>
                        </>
                      )}
                      {bioMod === 'respiratory' && (
                        <>
                          <line x1="140" y1="18" x2="140" y2="55" stroke="#D5E3FF" strokeWidth="6" />
                          <ellipse cx="105" cy="88" rx="34" ry="44" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="2" />
                          <ellipse cx="175" cy="88" rx="34" ry="44" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="2" />
                          <text x="105" y="92" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="600">
                            Right Lung
                          </text>
                          <text x="175" y="92" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="600">
                            Left Lung
                          </text>
                        </>
                      )}
                      {bioMod === 'digestive' && (
                        <>
                          <path
                            d="M140 16 L140 48 Q115 62 125 82 Q155 95 140 115 Q110 130 155 135"
                            fill="none"
                            stroke="#D2BBFF"
                            strokeWidth="10"
                            strokeLinecap="round"
                          />
                          <text x="178" y="75" fill="#FFFFFF" fontSize="10" fontWeight="600">
                            Stomach (HCl)
                          </text>
                          <text x="178" y="122" fill="#D5E3FF" fontSize="10" fontWeight="600">
                            Small Intestine
                          </text>
                        </>
                      )}
                      {bioMod === 'cell' && (
                        <>
                          <ellipse cx="140" cy="78" rx="115" ry="62" fill="#183152" stroke="#B0C8F1" strokeWidth="2.5" />
                          <circle cx="115" cy="74" r="24" fill="#5A00C6" stroke="#FFFFFF" strokeWidth="1.5" />
                          <text x="115" y="78" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="600">
                            Nucleus
                          </text>
                          <ellipse cx="195" cy="58" rx="22" ry="11" fill="#BA1A1A" stroke="#FFDAD6" strokeWidth="1.5" />
                          <text x="195" y="61" textAnchor="middle" fill="#FFFFFF" fontSize="8" fontWeight="600">
                            Mitochondria
                          </text>
                          <path
                            d="M 165 98 Q 185 90 205 98 M 168 106 Q 185 98 202 106 M 172 114 Q 185 106 198 114"
                            fill="none"
                            stroke="#B7C4FF"
                            strokeWidth="3"
                            strokeLinecap="round"
                          />
                          <text x="185" y="127" textAnchor="middle" fill="#D5E3FF" fontSize="9" fontWeight="600">
                            Golgi Body
                          </text>
                        </>
                      )}
                    </svg>
                  </div>
                </div>
              </div>
            )}

            {stemMode === 'atomic' && (
              <div className="relative z-0 grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-xl bg-dark-surface-container p-4 text-white space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="font-title text-sm font-bold">
                      {atomicModel === 'bohr' ? 'Bohr Atomic Model — Carbon (Z=6)' : 'Rutherford Nuclear Model'}
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setAtomicModel('bohr')}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          atomicModel === 'bohr' ? 'bg-light-secondary' : 'bg-white/10'
                        }`}
                      >
                        Bohr
                      </button>
                      <button
                        type="button"
                        onClick={() => setAtomicModel('rutherford')}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          atomicModel === 'rutherford' ? 'bg-light-secondary' : 'bg-white/10'
                        }`}
                      >
                        Rutherford
                      </button>
                    </div>
                  </div>
                  <svg viewBox="0 0 260 150" className="w-full h-44">
                    {atomicModel === 'bohr' ? (
                      <>
                        <circle cx="130" cy="75" r="14" fill="#BA1A1A" stroke="#FFFFFF" strokeWidth="2" />
                        <text x="130" y="79" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="700">
                          6p⁺ 6n⁰
                        </text>
                        <circle cx="130" cy="75" r="36" fill="none" stroke="#B0C8F1" strokeWidth="1.5" />
                        <circle cx="130" cy="75" r="60" fill="none" stroke="#B7C4FF" strokeWidth="1.5" />
                        <circle cx="166" cy="75" r="4" fill="#D2BBFF" />
                        <circle cx="94" cy="75" r="4" fill="#D2BBFF" />
                        <circle cx="130" cy="15" r="4" fill="#B7C4FF" />
                        <circle cx="190" cy="75" r="4" fill="#B7C4FF" />
                        <circle cx="130" cy="135" r="4" fill="#B7C4FF" />
                        <circle cx="70" cy="75" r="4" fill="#B7C4FF" />
                      </>
                    ) : (
                      <>
                        <circle cx="130" cy="75" r="10" fill="#BA1A1A" stroke="#FFFFFF" strokeWidth="2" />
                        <ellipse
                          cx="130"
                          cy="75"
                          rx="70"
                          ry="25"
                          transform="rotate(25 130 75)"
                          fill="none"
                          stroke="#B0C8F1"
                          strokeWidth="1.5"
                        />
                        <ellipse
                          cx="130"
                          cy="75"
                          rx="70"
                          ry="25"
                          transform="rotate(-35 130 75)"
                          fill="none"
                          stroke="#D2BBFF"
                          strokeWidth="1.5"
                        />
                      </>
                    )}
                  </svg>
                </div>

                <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-4 text-light-primary space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="font-title text-sm font-bold">Molecular Bonding Explorer</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setBondMol('h2o')}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          bondMol === 'h2o' ? 'bg-light-primary text-white' : 'bg-white'
                        }`}
                      >
                        H₂O
                      </button>
                      <button
                        type="button"
                        onClick={() => setBondMol('co2')}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          bondMol === 'co2' ? 'bg-light-primary text-white' : 'bg-white'
                        }`}
                      >
                        CO₂
                      </button>
                    </div>
                  </div>
                  <svg viewBox="0 0 220 120" className="w-full h-36">
                    {bondMol === 'h2o' ? (
                      <>
                        <line x1="110" y1="45" x2="65" y2="85" stroke="#0F294A" strokeWidth="4" />
                        <line x1="110" y1="45" x2="155" y2="85" stroke="#0F294A" strokeWidth="4" />
                        <circle cx="110" cy="45" r="18" fill="#BA1A1A" />
                        <text x="110" y="50" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
                          O
                        </text>
                        <circle cx="65" cy="85" r="12" fill="#1D4ED8" />
                        <text x="65" y="89" textAnchor="middle" fill="#FFFFFF" fontSize="11">
                          H
                        </text>
                        <circle cx="155" cy="85" r="12" fill="#1D4ED8" />
                        <text x="155" y="89" textAnchor="middle" fill="#FFFFFF" fontSize="11">
                          H
                        </text>
                      </>
                    ) : (
                      <>
                        <line x1="55" y1="60" x2="165" y2="60" stroke="#0F294A" strokeWidth="6" />
                        <circle cx="110" cy="60" r="16" fill="#0F294A" />
                        <text x="110" y="65" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
                          C
                        </text>
                        <circle cx="55" cy="60" r="16" fill="#BA1A1A" />
                        <text x="55" y="65" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
                          O
                        </text>
                        <circle cx="165" cy="60" r="16" fill="#BA1A1A" />
                        <text x="165" y="65" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
                          O
                        </text>
                      </>
                    )}
                  </svg>
                  <p className="text-xs font-semibold text-center">
                    {bondMol === 'h2o' ? 'H₂O: Polar Covalent • Bent 104.5°' : 'CO₂: Double Covalent • Linear 180°'}
                  </p>
                </div>
              </div>
            )}

            {stemMode === 'math' && (
              <div className="relative z-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg">Trigonometry &amp; Coordinate Plotter</h2>
                  <input
                    type="text"
                    value={mathFormula}
                    onChange={(e) => setMathFormula(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-light-outline-variant font-mono text-xs bg-light-surface text-light-primary"
                  />
                </div>
                <svg viewBox="0 0 400 160" className="w-full h-52 bg-light-surface-container-low rounded-xl border border-light-outline-variant/50">
                  <line x1="20" y1="80" x2="380" y2="80" stroke="#74777F" strokeWidth="1.5" />
                  <line x1="200" y1="10" x2="200" y2="150" stroke="#74777F" strokeWidth="1.5" />
                  <path
                    d="M 20 80 Q 65 20, 110 80 T 200 80 T 290 80 T 380 80"
                    fill="none"
                    stroke="#1D4ED8"
                    strokeWidth="3"
                  />
                  <text x="210" y="28" fill="#0F294A" fontSize="11" fontWeight="700">
                    {mathFormula}
                  </text>
                </svg>
              </div>
            )}

            {stemMode === 'newton' && (
              <div className="relative z-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg">Newton’s 2nd Law Live Simulation (F = m · a)</h2>
                  <span className="px-3 py-1 rounded-full bg-light-primary text-light-on-primary font-mono text-xs font-bold">
                    a = {accel} m/s²
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <label className="block space-y-1">
                    <span className="font-semibold">Applied Force F = {forceN} N</span>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      value={forceN}
                      onChange={(e) => setForceN(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Block Mass m = {massKg} kg</span>
                    <input
                      type="range"
                      min={1}
                      max={20}
                      value={massKg}
                      onChange={(e) => setMassKg(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                </div>
                <svg viewBox="0 0 360 120" className="w-full h-36 bg-light-surface-container-low rounded-xl">
                  <line x1="20" y1="92" x2="340" y2="92" stroke="#0F294A" strokeWidth="3" />
                  <rect x="90" y="42" width="60" height="50" rx="6" fill="#1D4ED8" />
                  <text x="120" y="72" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
                    {massKg} kg
                  </text>
                  <line x1="155" y1="67" x2={165 + forceN * 2} y2="67" stroke="#BA1A1A" strokeWidth="4" />
                  <text x={170 + forceN * 2} y="71" fill="#BA1A1A" fontSize="11" fontWeight="700">
                    F = {forceN} N
                  </text>
                </svg>
              </div>
            )}

            {stemMode === 'lab' && (
              <div className="relative z-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg">Shared Virtual Science Lab Workspace</h2>
                  <div className="flex gap-1.5">
                    {(['Teacher', 'Student Interactive'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setLabControl(m)}
                        className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                          labControl === m ? 'bg-light-primary text-white' : 'bg-light-surface-container'
                        }`}
                      >
                        {m} Control
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-xs opacity-80">
                  Launch a full-screen 3D experiment directly into the classroom or assign to students for live hands-on
                  manipulation.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { id: 'sim-5', title: 'H₂O Polar Bonding (3D)', sub: 'Chemistry' },
                    { id: 'sim-9', title: '3D Eukaryotic Cell', sub: 'Biology' },
                    { id: 'sim-1', title: '3D Solenoid Field', sub: 'Physics' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => navigate('sim-player')}
                      className="p-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant text-left hover:border-light-secondary cursor-pointer"
                    >
                      <span className="text-[10px] font-bold text-light-secondary uppercase">{s.sub}</span>
                      <p className="font-title text-sm font-bold text-light-primary mt-1">{s.title}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="relative z-0 flex items-center justify-between text-[11px] opacity-75 pt-2 border-t border-light-outline-variant/30">
              <span>Tool: {drawTool.toUpperCase()} • Draw directly over any diagram</span>
              <span>Synced with Sobhan, Allalpatti &amp; Global Students</span>
            </div>
          </div>
        </section>

        {/* Right Video Strip & Live Chat */}
        <aside className="lg:col-span-3 flex flex-col gap-3">
          <div className="bg-dark-surface-container rounded-xl p-3 space-y-2.5">
            <div className="relative rounded-lg overflow-hidden h-36 bg-dark-surface">
              <SafeImage
                src={IMAGES.chandSir}
                alt="Dr. Rajeshwar Mishra Live"
                className="w-full h-full object-cover object-top"
                fallbackText="Host"
              />
              <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">
                Dr. Rajeshwar Mishra (Host)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center text-[11px]">
              <div className="p-2 rounded-lg bg-dark-surface-container-high space-y-1">
                <SafeImage
                  src={IMAGES.studentAvatar}
                  alt="Aarav"
                  className="w-8 h-8 rounded-full mx-auto object-cover"
                  fallbackText="AK"
                />
                <p className="font-semibold">Aarav (Sobhan)</p>
              </div>
              <div className="p-2 rounded-lg bg-dark-surface-container-high space-y-1">
                <div className="w-8 h-8 rounded-full mx-auto bg-light-secondary text-white flex items-center justify-center font-bold">
                  ZA
                </div>
                <p className="font-semibold">Zara (Dubai)</p>
              </div>
            </div>
          </div>

          <div className="flex-1 bg-dark-surface-container rounded-xl p-3 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <h3 className="font-title text-sm font-bold text-white">Live Classroom Chat</h3>
              <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                {chatMessages.map((m, i) => (
                  <div key={i} className="p-2 rounded-lg bg-dark-surface-container-high">
                    <p className="font-bold text-dark-primary">{m.sender}</p>
                    <p className="text-dark-on-surface mt-0.5">{m.text}</p>
                  </div>
                ))}
              </div>
            </div>
            <form onSubmit={handleSendChat} className="flex gap-1.5">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Message class..."
                className="flex-1 h-9 px-2.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-xs text-white"
              />
              <button
                type="submit"
                className="px-3 rounded-lg bg-light-secondary text-white text-xs font-semibold cursor-pointer"
              >
                Send
              </button>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
};
