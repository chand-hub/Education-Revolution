import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useApp } from '../context/AppContext';
import { IMAGES } from '../data/instituteCatalog';
import { SafeImage } from '../components/SafeImage';
import { saveSimulationObservation } from '../services/dbService';

function buildPresetGroup(preset: string, is3D: boolean): { group: THREE.Group; animate: (t: number) => void } {
  const group = new THREE.Group();
  let animate = (t: number) => {
    group.rotation.y = t * 0.45;
  };

  if (preset === 'h2o') {
    const oGeo = new THREE.SphereGeometry(0.68, 36, 28);
    const oMat = new THREE.MeshStandardMaterial({ color: 0xba1a1a, roughness: 0.28, metalness: 0.15 });
    const oxygen = new THREE.Mesh(oGeo, oMat);
    oxygen.position.set(0, 0.25, 0);
    group.add(oxygen);

    const halfAngle = (104.5 / 2) * (Math.PI / 180);
    const bondLen = 1.65;
    const hGeo = new THREE.SphereGeometry(0.36, 32, 24);
    const hMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.25, metalness: 0.2 });
    const bondMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.5 });

    [-1, 1].forEach((dir) => {
      const hx = dir * Math.sin(halfAngle) * bondLen;
      const hy = 0.25 - Math.cos(halfAngle) * bondLen;
      const hMesh = new THREE.Mesh(hGeo, hMat);
      hMesh.position.set(hx, hy, 0);
      group.add(hMesh);

      const start = new THREE.Vector3(0, 0.25, 0);
      const end = new THREE.Vector3(hx, hy, 0);
      const mid = start.clone().add(end).multiplyScalar(0.5);
      const cylGeo = new THREE.CylinderGeometry(0.09, 0.09, start.distanceTo(end), 16);
      const bond = new THREE.Mesh(cylGeo, bondMat);
      bond.position.copy(mid);
      bond.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize());
      group.add(bond);
    });

    // Translucent sp3 lone-pair lobes
    const lobeGeo = new THREE.SphereGeometry(0.32, 20, 16);
    lobeGeo.scale(0.85, 1.45, 0.85);
    const lobeMat = new THREE.MeshStandardMaterial({
      color: 0xd2bbff,
      transparent: true,
      opacity: 0.35,
      roughness: 0.2,
    });
    [-0.55, 0.55].forEach((zOff) => {
      const lobe = new THREE.Mesh(lobeGeo, lobeMat);
      lobe.position.set(0, 1.05, zOff);
      lobe.rotation.x = zOff > 0 ? 0.5 : -0.5;
      group.add(lobe);
    });
  } else if (preset === 'carbon') {
    const nucGeo = new THREE.SphereGeometry(0.42, 32, 24);
    const nucMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3, metalness: 0.2 });
    group.add(new THREE.Mesh(nucGeo, nucMat));

    const ringMat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.4, metalness: 0.4 });
    const elecGeo = new THREE.SphereGeometry(0.11, 20, 16);
    const elecMat = new THREE.MeshStandardMaterial({
      color: 0xe9d5ff,
      emissive: 0x7c3aed,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });

    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.02, 12, 64), ringMat);
    ring1.rotation.x = Math.PI / 2;
    group.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.02, 12, 72), ringMat);
    ring2.rotation.x = Math.PI / 2.3;
    ring2.rotation.y = 0.25;
    group.add(ring2);

    const kElectrons = [0, Math.PI].map((phase) => {
      const m = new THREE.Mesh(elecGeo, elecMat);
      group.add(m);
      return { m, phase };
    });
    const lElectrons = [0, 1, 2, 3].map((i) => {
      const m = new THREE.Mesh(elecGeo, elecMat);
      group.add(m);
      return { m, phase: (i * Math.PI) / 2 };
    });

    animate = (t: number) => {
      if (is3D) group.rotation.y = t * 0.22;
      kElectrons.forEach(({ m, phase }) => {
        const a = t * 1.6 + phase;
        m.position.set(Math.cos(a) * 1.1, 0, Math.sin(a) * 1.1);
      });
      lElectrons.forEach(({ m, phase }) => {
        const a = -t * 1.1 + phase;
        const x = Math.cos(a) * 1.85;
        const z = Math.sin(a) * 1.85;
        m.position.set(x, Math.sin(a) * 0.35, z);
      });
    };
  } else if (preset === 'cell') {
    const membraneGeo = new THREE.SphereGeometry(1.8, 36, 28);
    membraneGeo.scale(1.35, 0.85, 1.0);
    const membraneMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.24,
      roughness: 0.15,
      metalness: 0.1,
    });
    group.add(new THREE.Mesh(membraneGeo, membraneMat));

    const nucGeo = new THREE.SphereGeometry(0.56, 32, 24);
    const nucMat = new THREE.MeshStandardMaterial({ color: 0x5a00c6, roughness: 0.35 });
    const nuc = new THREE.Mesh(nucGeo, nucMat);
    nuc.position.set(-0.65, 0.1, 0.1);
    group.add(nuc);

    const mitoGeo = new THREE.CapsuleGeometry(0.18, 0.45, 8, 16);
    const mitoMat = new THREE.MeshStandardMaterial({ color: 0xba1a1a, roughness: 0.35 });
    [
      [0.8, 0.35, 0.3],
      [0.65, -0.45, -0.3],
    ].forEach(([x, y, z]) => {
      const m = new THREE.Mesh(mitoGeo, mitoMat);
      m.position.set(x, y, z);
      m.rotation.z = 0.7;
      group.add(m);
    });

    const golgiMat = new THREE.MeshStandardMaterial({ color: 0xb7c4ff, roughness: 0.3 });
    [0, 1, 2].forEach((idx) => {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.32 + idx * 0.09, 0.04, 10, 28, Math.PI * 0.9), golgiMat);
      arc.position.set(0.55, -0.25, 0.4);
      arc.rotation.x = 0.5;
      group.add(arc);
    });
  } else {
    // Solenoid magnetic field
    const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.82 });
    for (let i = -4; i <= 4; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.06, 14, 48), copperMat);
      coil.position.x = i * 0.32;
      coil.rotation.y = Math.PI / 2;
      group.add(coil);
    }
    const fluxMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.4,
      roughness: 0.2,
    });
    [-0.4, 0, 0.4].forEach((yOff) => {
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3.4, 12), fluxMat);
      line.position.y = yOff;
      line.rotation.z = Math.PI / 2;
      group.add(line);
    });
  }

  return { group, animate };
}

export const SimulationPlayer3D: React.FC = () => {
  const { navigate, currentUser, simulations, activeSimId, launchSimulation, showToast } = useApp();
  const sim = simulations.find((s) => s.id === activeSimId) || simulations[4];

  const [playing, setPlaying] = useState(true);
  const [is3D, setIs3D] = useState(true);
  const [webglFallback, setWebglFallback] = useState(false);
  const [labelsOn, setLabelsOn] = useState(true);
  const [rotationDeg, setRotationDeg] = useState(25);
  const [zoomScale, setZoomScale] = useState(1.0);
  const [step, setStep] = useState(1);
  const [speed, setSpeed] = useState<'0.5x' | '1.0x' | '2.0x'>('1.0x');
  const [modeRole, setModeRole] = useState<'Student' | 'Teacher'>('Student');
  const [obsNote, setObsNote] = useState('');
  const [savingObs, setSavingObs] = useState(false);
  const [savedNotes, setSavedNotes] = useState<string[]>([
    'Observed lone-pair repulsion compressing H–O–H bond angle to 104.5°.',
  ]);

  const threeContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animAngleRef = useRef(0);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const rotationRef = useRef(rotationDeg);
  const zoomRef = useRef(zoomScale);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    rotationRef.current = rotationDeg;
  }, [rotationDeg]);
  useEffect(() => {
    zoomRef.current = zoomScale;
  }, [zoomScale]);

  // Genuine Three.js WebGL PBR Renderer when is3D === true
  useEffect(() => {
    if (!is3D || webglFallback) return;
    const container = threeContainerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      const testCanvas = document.createElement('canvas');
      const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
      if (!gl) {
        setWebglFallback(true);
        return;
      }
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFallback(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 420;
    renderer.setSize(width, height);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070c17);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 1.2, 5.0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;

    scene.add(new THREE.AmbientLight(0xd5e3ff, 0.7));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const grid = new THREE.GridHelper(10, 20, 0x1d4ed8, 0x16253b);
    grid.position.y = -2.0;
    scene.add(grid);

    const { group, animate } = buildPresetGroup(sim.simPreset, true);
    scene.add(group);

    const observer = new ResizeObserver((entries) => {
      if (!renderer) return;
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    observer.observe(container);

    let rafId = 0;
    const renderLoop = () => {
      const mult = speedRef.current === '0.5x' ? 0.5 : speedRef.current === '2.0x' ? 2.0 : 1.0;
      if (playingRef.current) {
        animAngleRef.current += 0.015 * mult;
      }
      animate(animAngleRef.current + (rotationRef.current * Math.PI) / 180);
      group.scale.setScalar(zoomRef.current);
      controls.update();
      renderer?.render(scene, camera);
      rafId = window.requestAnimationFrame(renderLoop);
    };
    rafId = window.requestAnimationFrame(renderLoop);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      controls.dispose();
      envTexture.dispose();
      pmrem.dispose();
      renderer?.dispose();
      if (renderer?.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [is3D, webglFallback, sim.simPreset]);

  // 2D Interactive HTML5 Canvas Fallback / Diagram Renderer
  useEffect(() => {
    if (is3D && !webglFallback) return;
    let rafId = 0;
    const speedMult = speed === '0.5x' ? 0.5 : speed === '2.0x' ? 2.0 : 1.0;

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (playing) {
        animAngleRef.current += 0.015 * speedMult;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#070C17';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(176, 200, 241, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(zoomScale, zoomScale);
      const totalRot = (rotationDeg * Math.PI) / 180;

      if (sim.simPreset === 'h2o') {
        const bondLen = 110;
        const halfAngle = (104.5 / 2) * (Math.PI / 180);
        const h1x = Math.sin(halfAngle) * bondLen * Math.cos(totalRot * 0.4);
        const h1y = Math.cos(halfAngle) * bondLen;
        const h2x = -Math.sin(halfAngle) * bondLen * Math.cos(totalRot * 0.4);
        const h2y = Math.cos(halfAngle) * bondLen;
        ctx.strokeStyle = '#93C5FD';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(0, -25);
        ctx.lineTo(h1x, h1y - 25);
        ctx.moveTo(0, -25);
        ctx.lineTo(h2x, h2y - 25);
        ctx.stroke();

        ctx.fillStyle = '#BA1A1A';
        ctx.beginPath();
        ctx.arc(0, -25, 42, 0, Math.PI * 2);
        ctx.fill();

        [
          { x: h1x, y: h1y - 25, lbl: 'H⁺' },
          { x: h2x, y: h2y - 25, lbl: 'H⁺' },
        ].forEach((at) => {
          ctx.fillStyle = '#1D4ED8';
          ctx.beginPath();
          ctx.arc(at.x, at.y, 24, 0, Math.PI * 2);
          ctx.fill();
          if (labelsOn) {
            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 12px Instrument Sans, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(at.lbl, at.x, at.y + 4);
          }
        });
        if (labelsOn) {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 14px Instrument Sans, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Oxygen (δ−)', 0, -20);
        }
      } else if (sim.simPreset === 'carbon') {
        [58, 108].forEach((r) => {
          ctx.strokeStyle = 'rgba(176,200,241,0.45)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.stroke();
        });
        ctx.fillStyle = '#BA1A1A';
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.fill();
      } else if (sim.simPreset === 'cell') {
        ctx.fillStyle = '#183152';
        ctx.strokeStyle = '#B0C8F1';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 0, 150, 92, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#5A00C6';
        ctx.beginPath();
        ctx.arc(-40, -10, 36, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = '#60A5FA';
        ctx.lineWidth = 2;
        for (let offset = -55; offset <= 55; offset += 27) {
          ctx.beginPath();
          ctx.moveTo(-165, offset);
          ctx.lineTo(165, offset);
          ctx.stroke();
        }
        for (let i = -4; i <= 4; i++) {
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(i * 26, 0, 14, 52, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };
    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, is3D, webglFallback, labelsOn, rotationDeg, zoomScale, speed, sim.simPreset]);

  const handleSaveObservation = async () => {
    if (!obsNote.trim()) return;
    const text = obsNote.trim();
    setObsNote('');
    setSavedNotes((prev) => [text, ...prev]);
    if (currentUser) {
      setSavingObs(true);
      try {
        await saveSimulationObservation(sim.id, currentUser.uid, text);
        showToast('Lab observation saved to Firestore notebook.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to save observation.');
      } finally {
        setSavingObs(false);
      }
    } else {
      showToast('Observation logged locally.');
    }
  };

  return (
    <div className="min-h-screen bg-dark-background text-dark-on-background flex flex-col">
      <header className="bg-light-primary text-light-on-primary px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-light-on-primary/15">
        <div className="flex items-center gap-3">
          <SafeImage
            src={IMAGES.logo}
            alt="ERI Logo"
            className="w-9 h-9 rounded-md object-contain bg-light-surface-container-lowest p-0.5 shrink-0"
            fallbackText="ERI"
          />
          <div>
            <h1 className="font-display text-sm sm:text-base leading-tight">{sim.title}</h1>
            <p className="text-[11px] text-light-primary-container/80">
              {sim.subject} • {sim.classRange} •{' '}
              {is3D && !webglFallback ? 'Three.js WebGL 3D (Orbit Drag Enabled)' : '2D Diagram Mode'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sim.id}
            onChange={(e) => launchSimulation(e.target.value)}
            className="h-8 px-2.5 rounded bg-light-on-primary/15 text-xs font-semibold text-white border border-white/20"
          >
            {simulations
              .filter((s) => s.enabled)
              .map((s) => (
                <option key={s.id} value={s.id} className="text-light-primary">
                  {s.subject}: {s.title}
                </option>
              ))}
          </select>
          <button
            type="button"
            onClick={() => setModeRole((r) => (r === 'Student' ? 'Teacher' : 'Student'))}
            className="px-3 py-1 rounded bg-light-secondary text-xs font-semibold cursor-pointer"
          >
            {modeRole} Mode
          </button>
          <button
            type="button"
            onClick={() => navigate('science-lab')}
            className="px-3 py-1 rounded bg-light-on-primary/15 text-xs font-semibold cursor-pointer"
          >
            ← Lab Catalog
          </button>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3">
        <aside className="lg:col-span-3 bg-dark-surface-container rounded-xl p-4 space-y-4">
          <div>
            <span className="font-label text-[11px] uppercase tracking-wider text-dark-primary font-semibold">
              Experiment Brief • Step {step} of 3
            </span>
            <h2 className="font-title text-sm font-bold text-white mt-1">{sim.title}</h2>
            <p className="text-xs text-dark-on-background/80 mt-1">{sim.description}</p>
          </div>

          <div className="p-3 rounded-lg bg-dark-surface-container-high space-y-2 text-xs">
            <p className="font-bold text-dark-primary">Guided Procedure</p>
            <p className={step === 1 ? 'text-white font-semibold' : 'opacity-65'}>
              1. Drag inside the 3D WebGL viewport to inspect structure &amp; labels.
            </p>
            <p className={step === 2 ? 'text-white font-semibold' : 'opacity-65'}>
              2. Rotate axis slider &amp; zoom in to examine core interactions.
            </p>
            <p className={step === 3 ? 'text-white font-semibold' : 'opacity-65'}>
              3. Record quantitative formula observation into Firestore notebook.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-dark-surface-container-high space-y-2 text-xs">
            <label className="block font-semibold text-dark-primary">Manual Rotation: {rotationDeg}°</label>
            <input
              type="range"
              min={-180}
              max={180}
              value={rotationDeg}
              onChange={(e) => setRotationDeg(Number(e.target.value))}
              className="w-full"
            />
            <label className="block font-semibold text-dark-primary pt-1">
              Zoom Scale: {zoomScale.toFixed(1)}x
            </label>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.1}
              value={zoomScale}
              onChange={(e) => setZoomScale(Number(e.target.value))}
              className="w-full"
            />
          </div>
        </aside>

        <section className="lg:col-span-6 bg-dark-surface-container rounded-xl p-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="px-3 py-1.5 rounded-lg bg-light-secondary text-white text-xs font-semibold cursor-pointer"
              >
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRotationDeg(25);
                  setZoomScale(1.0);
                  setStep(1);
                }}
                className="px-3 py-1.5 rounded-lg bg-dark-surface-container-high text-xs font-semibold cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  setWebglFallback(false);
                  setIs3D((v) => !v);
                }}
                className="px-3 py-1.5 rounded-lg bg-dark-surface-container-high text-xs font-semibold cursor-pointer"
              >
                {is3D && !webglFallback ? 'Switch to 2D View' : 'Switch to 3D WebGL'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setLabelsOn((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                labelsOn ? 'bg-success text-white' : 'bg-dark-surface-container-high'
              }`}
            >
              Labels: {labelsOn ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="relative flex-1 min-h-[380px] rounded-xl border border-dark-outline-variant/60 bg-dark-surface-container-lowest overflow-hidden">
            {is3D && !webglFallback ? (
              <div ref={threeContainerRef} className="w-full h-full min-h-[380px]" />
            ) : (
              <canvas ref={canvasRef} width={720} height={420} className="w-full h-full" />
            )}
            {labelsOn && (
              <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded bg-black/65 text-[11px] font-mono text-dark-primary">
                {sim.formula}
              </div>
            )}
          </div>
        </section>

        <aside className="lg:col-span-3 bg-dark-surface-container rounded-xl p-4 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h3 className="font-title text-sm font-bold text-white">Scientific Analysis</h3>
            <div className="p-3 rounded-lg bg-dark-surface-container-high space-y-1">
              <p className="text-[11px] text-dark-primary">Key Governing Equation</p>
              <p className="font-mono text-sm font-bold text-white">{sim.formula}</p>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-dark-primary">Live Observations ({savedNotes.length})</p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                {savedNotes.map((n, i) => (
                  <div key={i} className="p-2 rounded bg-dark-surface-container-high text-dark-on-surface">
                    {n}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <input
              type="text"
              value={obsNote}
              onChange={(e) => setObsNote(e.target.value)}
              placeholder="Record lab observation..."
              className="w-full h-9 px-2.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-xs text-white"
            />
            <button
              type="button"
              disabled={savingObs}
              onClick={() => void handleSaveObservation()}
              className="w-full py-2 rounded-lg bg-light-secondary text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
            >
              {savingObs ? 'Saving to Firestore...' : 'Save Lab Observation'}
            </button>
          </div>
        </aside>
      </div>

      <footer className="bg-dark-surface-container border-t border-dark-outline-variant/50 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="px-3 py-1 rounded bg-dark-surface-container-high font-semibold cursor-pointer"
          >
            ← Prev Step
          </button>
          <span className="font-mono px-2">Step {step} of 3</span>
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(3, s + 1))}
            className="px-3 py-1 rounded bg-light-secondary text-white font-semibold cursor-pointer"
          >
            Next Step →
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-dark-primary mr-1">Speed:</span>
          {(['0.5x', '1.0x', '2.0x'] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              className={`px-2.5 py-1 rounded font-mono cursor-pointer ${
                speed === sp ? 'bg-light-secondary text-white font-bold' : 'bg-dark-surface-container-high'
              }`}
            >
              {sp}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
};
