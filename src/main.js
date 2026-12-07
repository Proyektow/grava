import './styles.css';
import {
  MATERIALS,
  formatGeologicalDate,
  getDateKey,
  holdProgressToRadius,
  radiusToGrams,
} from './constants/materials.js';
import {
  addFossilToToday,
  addObsidianAshToToday,
  clearDemoStrata,
  compactTodayToStratum,
  deleteStone,
  getAllStones,
  getAllStrata,
  getSettings,
  getTodaySediment,
  initDB,
  saveAllStones,
  saveAudioBlob,
  saveSettings,
  saveStone,
  saveTodaySediment,
} from './storage/strataDB.js';
import { FoleyEngine } from './audio/foleyEngine.js';
import { VesselPhysics } from './physics/vessel.js';
import { MineralRenderer } from './render/mineralRenderer.js';
import { StrataUI } from './ui/strataDrawer.js';
import { generateLithograph, shareOrDownloadLithograph } from './export/lithograph.js';

async function bootstrap() {
  await initDB();

  const [initialStones, initialSediment, initialStrata, settings] = await Promise.all([
    getAllStones(),
    getTodaySediment(),
    getAllStrata(),
    getSettings(),
  ]);

  let todaySediment = initialSediment;
  let strataList = initialStrata;
  let soundEnabled = settings.soundEnabled !== false;

  const canvas = document.getElementById('vessel-canvas');
  const btnSound = document.getElementById('btn-sound');
  const btnWind = document.getElementById('btn-wind');
  const btnGyro = document.getElementById('btn-gyro');
  const notchBtn = document.getElementById('strata-notch');
  const notchText = document.getElementById('notch-text');
  const sieveTab = document.getElementById('sieve-tab');

  const foley = new FoleyEngine();
  foley.setEnabled(soundEnabled);
  btnSound.classList.toggle('is-active', soundEnabled);
  btnSound.setAttribute('aria-pressed', String(soundEnabled));

  let persistTimer = null;
  let sedimentSaveTimer = null;

  const updateNotchReadout = () => {
    const vesselGrams = physics ? physics.getTotalStoneGrams() : 0;
    const todayGrams = todaySediment ? todaySediment.totalGrams || 0 : 0;
    const total = vesselGrams + todayGrams;
    notchText.textContent = `${formatGeologicalDate(getDateKey())} · ${total}g`;
  };

  const scheduleStonesPersist = (delay = 450) => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      if (!physics) return;
      saveAllStones(physics.exportStoneStates()).catch(() => {});
    }, delay);
  };

  const scheduleSedimentPersist = (bins) => {
    if (bins) todaySediment.heightBins = [...bins];
    clearTimeout(sedimentSaveTimer);
    sedimentSaveTimer = setTimeout(() => {
      saveTodaySediment(todaySediment).catch(() => {});
    }, 300);
  };

  const uiState = {
    fractureId: null,
    fractureProgress: 0,
    playingAudioId: null,
    playingProgress: 0,
    molding: {
      active: false,
      x: 0,
      y: 0,
      radius: 22,
      grams: 36,
      material: 'ochre',
      seed: 12345,
      isAudioMode: false,
      recordElapsed: 0,
      livePeaks: [],
    },
  };

  const physics = new VesselPhysics(window.innerWidth, window.innerHeight, {
    onCollision: (matA, matB, relSpeed, massA, massB, pairKey) => {
      foley.playCollision(matA, matB, relSpeed, massA, massB, pairKey);
    },
    onObsidianShatter: async (stone) => {
      foley.playObsidianShatter();
      if (navigator.vibrate) navigator.vibrate([18, 25, 40]);
      await deleteStone(stone.id);
      todaySediment = await addObsidianAshToToday(stone.grams || 40);
      physics.setSedimentState(todaySediment);
      updateNotchReadout();
      ui.showStatus('Obsidiana descargada · ceniza integrada al estrato');
    },
    onTectonicWeld: async (breccia) => {
      foley.playTectonicWeld();
      if (navigator.vibrate) navigator.vibrate([25, 20, 35]);
      await saveAllStones(physics.exportStoneStates());
      updateNotchReadout();
      ui.showStatus(`Brecha mineral soldada (${breccia.components.length} piezas)`);
    },
    onCrustShed: async (stone) => {
      foley.playCrustCrack();
      if (navigator.vibrate) navigator.vibrate(20);
      await saveStone(stone);
      ui.showStatus('Costra calcárea desprendida · ya puedes fracturarla');
    },
    onSandSettled: (bins) => {
      scheduleSedimentPersist(bins);
    },
  });

  const renderer = new MineralRenderer(canvas);
  physics.setSedimentState(todaySediment);
  physics.loadStones(initialStones);
  updateNotchReadout();

  const handleFractureStone = async (stoneId) => {
    const res = physics.fractureStone(stoneId);
    if (!res.ok) {
      if (res.blockedByCrust) {
        if (navigator.vibrate) navigator.vibrate([15, 30, 15]);
        ui.showStatus('Costra de 72h: golpéala contra una piedra o pared antes de fracturar');
      }
      return false;
    }

    foley.playFractureExplosion(res.stone.material, res.stone.grams);
    if (navigator.vibrate) navigator.vibrate([30, 18, 12]);
    ui.closeSpecimenLens();

    await deleteStone(stoneId);
    todaySediment = await addFossilToToday(res.fossilsToAdd, res.materialMassMap);
    physics.setSedimentState(todaySediment);
    updateNotchReadout();
    return true;
  };

  const ui = new StrataUI({
    onMoldCommit: async (payload) => {
      const stone = {
        id: `stone-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        material: payload.material,
        text: payload.text,
        grams: payload.grams,
        radius: payload.radius,
        seed: payload.seed,
        x: Math.max(payload.radius + 16, Math.min(physics.width - payload.radius - 16, payload.x)),
        y: Math.max(payload.radius + 64, Math.min(physics.height - payload.radius - 30, payload.y)),
        angle: (Math.random() - 0.5) * 0.4,
        createdAt: Date.now(),
        crustCracked: false,
        audioId: null,
        waveform: null,
        isBreccia: false,
        components: null,
      };
      physics.addStone(stone, { x: 0, y: 1.2 });
      await saveStone(stone);
      updateNotchReadout();
      foley.playCollision(stone.material, 'wall', 3.5, 2, 4, '');
    },
    onMoldCancel: () => {},
    onFractureRequest: (stoneId) => handleFractureStone(stoneId),
    onSplitRequest: async (stoneId) => {
      const restored = physics.splitBreccia(stoneId);
      if (restored) {
        foley.playCrustCrack();
        await saveAllStones(physics.exportStoneStates());
        updateNotchReadout();
        ui.showStatus(`Brecha escindida en ${restored.length} especímenes`);
      }
    },
    onDebugAgeRequest: async (stoneId) => {
      const entry = physics.stones.get(stoneId);
      if (!entry) return;
      entry.data.createdAt -= 24 * 3600000;
      entry.data.crustCracked = false;
      physics.updateAging();
      await saveStone(entry.data);
      ui.openSpecimenLens(entry);
      ui.showStatus(`Espécimen envejecido +24h (${Math.floor(entry.ageHours)}h totales)`);
    },
    onPlayAudio: (blob, audioId, onEnded) => {
      uiState.playingAudioId = audioId;
      uiState.playingProgress = 0;
      if (!blob) {
        // Muestra auditiva cristalina para fósiles de demostración
        foley.playCollision('cobalt', 'wall', 8.5, 2, 2, '');
        setTimeout(() => {
          uiState.playingAudioId = null;
          uiState.playingProgress = 0;
          if (onEnded) onEnded();
        }, 700);
        return;
      }
      foley.playAudioBlob(
        blob,
        (prog) => {
          uiState.playingProgress = prog;
        },
        () => {
          uiState.playingAudioId = null;
          uiState.playingProgress = 0;
          if (onEnded) onEnded();
        }
      );
    },
    onStopAudio: () => {
      foley.stopAudioPlayback();
      uiState.playingAudioId = null;
      uiState.playingProgress = 0;
    },
    onCompactToday: async () => {
      const res = await compactTodayToStratum();
      if (!res) {
        ui.showStatus('No hay sedimento nuevo para compactar hoy');
        return;
      }
      todaySediment = res.todaySediment;
      strataList = await getAllStrata();
      physics.setSedimentState(todaySediment);
      ui.refreshStrataData({ strata: strataList, todaySediment });
      updateNotchReadout();
      foley.playTectonicWeld();
      ui.showStatus(`Estrato ${res.compacted.label} sellado en el archivo`);
    },
    onRequestLithograph: async () => {
      ui.showStatus('Grabando litografía 1080×1920...');
      const result = await generateLithograph({ strata: strataList, todaySediment });
      ui.openLithographSheet(result);
    },
    onDownloadLithograph: (result) => {
      const link = document.createElement('a');
      link.href = result.dataUrl;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      ui.showStatus('Lámina PNG descargada');
    },
    onShareLithograph: async (result) => {
      await shareOrDownloadLithograph(result);
    },
    onClearDemo: async () => {
      await clearDemoStrata();
      strataList = await getAllStrata();
      ui.refreshStrataData({ strata: strataList, todaySediment });
      ui.showStatus('Estratos de demostración eliminados');
    },
    onNeedleStart: () => {
      foley.unlock();
      foley.startStrataNeedle();
    },
    onNeedleScrub: (layer) => {
      foley.updateStrataNeedle(layer);
    },
    onNeedleEnd: () => {
      foley.stopStrataNeedle();
    },
  });

  // =========================================================================
  // INTERRUPTORES SUPERIORES Y LENGÜETA TAMIZ
  // =========================================================================
  btnSound.addEventListener('click', async () => {
    await foley.unlock();
    soundEnabled = !soundEnabled;
    foley.setEnabled(soundEnabled);
    btnSound.classList.toggle('is-active', soundEnabled);
    btnSound.setAttribute('aria-pressed', String(soundEnabled));
    await saveSettings({ soundEnabled });
  });

  // Tamiz de Latón (clic o arrastre lateral de la lengüeta derecha)
  const toggleSieve = async (forceVal = null) => {
    await foley.unlock();
    const next = forceVal === null ? !physics.sieveOpen : Boolean(forceVal);
    if (next === physics.sieveOpen) return;
    physics.setSieveOpen(next);
    sieveTab.classList.toggle('is-open', next);
    sieveTab.setAttribute('aria-pressed', String(next));
    foley.playSieveSlide(next);
    if (navigator.vibrate) navigator.vibrate(15);
  };

  let sieveDrag = null;
  sieveTab.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    sieveDrag = { startX: e.clientX, moved: false };
    sieveTab.setPointerCapture(e.pointerId);
  });
  sieveTab.addEventListener('pointermove', (e) => {
    if (!sieveDrag) return;
    const dx = e.clientX - sieveDrag.startX;
    if (Math.abs(dx) > 16) {
      sieveDrag.moved = true;
      if (dx < -18 && !physics.sieveOpen) {
        toggleSieve(true);
        sieveDrag = null;
      } else if (dx > 18 && physics.sieveOpen) {
        toggleSieve(false);
        sieveDrag = null;
      }
    }
  });
  sieveTab.addEventListener('pointerup', () => {
    if (sieveDrag && !sieveDrag.moved) {
      toggleSieve();
    }
    sieveDrag = null;
  });

  // Muesca superior -> abrir Corte Geológico por toque o arrastre hacia abajo
  const openDrawerFromNotch = async () => {
    await foley.unlock();
    strataList = await getAllStrata();
    ui.openStrataDrawer({ strata: strataList, todaySediment });
    notchBtn.setAttribute('aria-expanded', 'true');
  };

  let notchDrag = null;
  notchBtn.addEventListener('pointerdown', (e) => {
    notchDrag = { startY: e.clientY, triggered: false };
    notchBtn.setPointerCapture(e.pointerId);
  });
  notchBtn.addEventListener('pointermove', (e) => {
    if (!notchDrag || notchDrag.triggered) return;
    if (e.clientY - notchDrag.startY > 26) {
      notchDrag.triggered = true;
      openDrawerFromNotch();
    }
  });
  notchBtn.addEventListener('pointerup', () => {
    if (notchDrag && !notchDrag.triggered) {
      openDrawerFromNotch();
    }
    notchDrag = null;
  });

  // Viento por Soplido (micrófono)
  let windMicOn = false;
  let lastWindSoundAt = 0;
  const triggerWind = (strength, dirX = 0) => {
    physics.applyWindGust(strength, dirX);
    const now = performance.now();
    if (now - lastWindSoundAt > 260) {
      lastWindSoundAt = now;
      foley.playWindGust(strength);
    }
  };

  btnWind.addEventListener('click', async () => {
    await foley.unlock();
    if (windMicOn) {
      foley.stopBlowDetector();
      windMicOn = false;
      btnWind.classList.remove('is-wind-active');
      btnWind.setAttribute('aria-pressed', 'false');
      return;
    }

    const res = await foley.startBlowDetector((strength) => {
      triggerWind(strength, (Math.random() - 0.5) * 0.4);
    });

    if (res.ok) {
      windMicOn = true;
      btnWind.classList.add('is-wind-active');
      btnWind.setAttribute('aria-pressed', 'true');
      ui.showStatus('Sopla al micrófono para agitar el vaso (o usa 2 dedos arriba)');
    } else {
      // Fallback visual + ráfaga inmediata para que siempre sea útil
      triggerWind(0.85, 0);
      ui.showStatus('Sin micrófono · desliza 2 dedos arriba (o Shift+Arrastra) para viento');
    }
  });

  // Giroscopio y Sacudida (GIRO)
  let gyroEnabled = false;
  let lastShakeAt = 0;
  const onDeviceOrientation = (ev) => {
    if (!gyroEnabled) return;
    const gamma = typeof ev.gamma === 'number' ? ev.gamma : 0; // izquierda/derecha (-90..90)
    const beta = typeof ev.beta === 'number' ? ev.beta : 45; // inclinación frente/atrás
    const gx = Math.max(-1.2, Math.min(1.2, (gamma / 45) * 1.1));
    const gy = Math.max(-0.9, Math.min(1.3, ((beta - 12) / 52) * 1.1));
    physics.setGravity(gx, Math.abs(gy) < 0.15 ? 0.25 : gy);
  };

  const onDeviceMotion = (ev) => {
    if (!gyroEnabled) return;
    const acc = ev.acceleration || ev.accelerationIncludingGravity;
    if (!acc) return;
    const mag = Math.hypot(acc.x || 0, acc.y || 0, acc.z || 0);
    const threshold = ev.acceleration ? 16 : 25;
    const now = performance.now();
    if (mag > threshold && now - lastShakeAt > 420) {
      lastShakeAt = now;
      physics.applyShake(1.1);
    }
  };

  btnGyro.addEventListener('click', async () => {
    await foley.unlock();
    if (gyroEnabled) {
      gyroEnabled = false;
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('devicemotion', onDeviceMotion);
      physics.setGravity(0, 1.0);
      btnGyro.classList.remove('is-active');
      btnGyro.setAttribute('aria-pressed', 'false');
      ui.showStatus('Gravedad fija restaurada');
      return;
    }

    try {
      if (
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function'
      ) {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') {
          ui.showStatus('Permiso de giroscopio denegado · usa teclas A/D en escritorio');
          return;
        }
      }
      if (
        typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function'
      ) {
        await DeviceMotionEvent.requestPermission().catch(() => {});
      }

      gyroEnabled = true;
      window.addEventListener('deviceorientation', onDeviceOrientation);
      window.addEventListener('devicemotion', onDeviceMotion);
      btnGyro.classList.add('is-active');
      btnGyro.setAttribute('aria-pressed', 'true');
      ui.showStatus('Sensores calibrados · inclina o agita el recipiente');
    } catch {
      ui.showStatus('Sensores no disponibles · usa A/D/W/Espacio en escritorio');
    }
  });

  // =========================================================================
  // CONTROLES DE ESCRITORIO (TECLADO PARA GRAVEDAD Y SACUDIDA)
  // =========================================================================
  const keysHeld = new Set();
  const updateKeyboardGravity = () => {
    if (gyroEnabled) return;
    let gx = 0;
    let gy = 1.0;
    if (keysHeld.has('ArrowLeft') || keysHeld.has('KeyA')) gx -= 0.85;
    if (keysHeld.has('ArrowRight') || keysHeld.has('KeyD')) gx += 0.85;
    if (keysHeld.has('ArrowUp') || keysHeld.has('KeyW')) gy = -0.65;
    if (keysHeld.has('ArrowDown') || keysHeld.has('KeyS')) gy = 1.35;
    physics.setGravity(gx, gy);
  };

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (ui.isAnyModalOpen()) return;

    if (e.code === 'Space') {
      e.preventDefault();
      foley.unlock();
      physics.applyShake(1.1);
      return;
    }
    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'].includes(
        e.code
      )
    ) {
      keysHeld.add(e.code);
      updateKeyboardGravity();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (keysHeld.has(e.code)) {
      keysHeld.delete(e.code);
      updateKeyboardGravity();
    }
  });

  // =========================================================================
  // MÁQUINA DE GESTOS SOBRE EL LIENZO (MOLDEO, CANICA SONORA, ARRASTRE, FRACTURA, VIENTO)
  // =========================================================================
  const activePointers = new Map();
  let twoFingerStartY = null;
  let gesture = null;
  let lastHapticAt = 0;

  const cancelMoldGesture = () => {
    uiState.molding.active = false;
    foley.stopMoldTone();
    if (uiState.molding.isAudioMode) {
      foley.stopVoiceRecording().catch(() => {});
      uiState.molding.isAudioMode = false;
    }
  };

  const finalizeAudioMarble = async (x, y) => {
    uiState.molding.active = false;
    uiState.molding.isAudioMode = false;
    foley.stopMoldTone();

    const rec = await foley.stopVoiceRecording();
    if (!rec || !rec.blob) {
      ui.showStatus('Audio demasiado breve para grabar');
      return;
    }

    const audioId = `audio-${Date.now()}-${Math.floor(Math.random() * 999)}`;
    await saveAudioBlob(audioId, rec.blob, {
      mimeType: rec.mimeType,
      duration: rec.duration,
      waveform: rec.waveform,
    });

    const radius = 22;
    const grams = radiusToGrams('cobalt', radius);
    const stone = {
      id: `marble-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      material: 'cobalt',
      text: `Canica sonora (${rec.duration.toFixed(1)}s)`,
      grams,
      radius,
      seed: Math.floor(Math.random() * 999999),
      x: Math.max(radius + 16, Math.min(physics.width - radius - 16, x)),
      y: Math.max(radius + 64, Math.min(physics.height - radius - 30, y)),
      angle: 0,
      createdAt: Date.now(),
      crustCracked: false,
      audioId,
      waveform: rec.waveform,
      duration: rec.duration,
      isBreccia: false,
      components: null,
    };

    physics.addStone(stone, { x: 0, y: 1.0 });
    await saveStone(stone);
    updateNotchReadout();
    foley.playCollision('cobalt', 'wall', 5.0, 2, 4, '');
    ui.showStatus(`Canica sonora sellada (${rec.duration.toFixed(1)}s)`);
  };

  canvas.addEventListener('pointerdown', async (e) => {
    if (ui.isAnyModalOpen()) {
      // Cerrar lupa o compositor si tocan fuera
      if (!document.getElementById('specimen-lens').hidden) ui.closeSpecimenLens();
      return;
    }

    await foley.unlock();
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    activePointers.set(e.pointerId, { x, y, startX: x, startY: y });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    // Gesto de dos dedos para viento fallback
    if (activePointers.size === 2) {
      if (gesture && gesture.mode === 'mold-growing') cancelMoldGesture();
      gesture = { mode: 'two-finger-wind' };
      const pts = Array.from(activePointers.values());
      twoFingerStartY = (pts[0].y + pts[1].y) * 0.5;
      return;
    }

    if (activePointers.size > 2) return;

    // Shift+Drag en escritorio para viento
    if (e.shiftKey) {
      gesture = { mode: 'shift-wind', lastY: y, lastX: x };
      return;
    }

    const hit = physics.getStoneAt(x, y);
    const now = performance.now();

    if (hit) {
      gesture = {
        mode: 'stone-pending',
        pointerId: e.pointerId,
        stoneId: hit.data.id,
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        startedAt: now,
        chargeStarted: false,
        fractured: false,
      };
    } else {
      gesture = {
        mode: 'empty-pending',
        pointerId: e.pointerId,
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        startedAt: now,
        seed: Math.floor(Math.random() * 999999) + 17,
        audioStarted: false,
      };
    }
  });

  canvas.addEventListener('pointermove', async (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (activePointers.has(e.pointerId)) {
      activePointers.get(e.pointerId).x = x;
      activePointers.get(e.pointerId).y = y;
    }

    if (!gesture) return;

    // 2 dedos hacia arriba -> viento
    if (gesture.mode === 'two-finger-wind' && activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const avgY = (pts[0].y + pts[1].y) * 0.5;
      const dy = twoFingerStartY - avgY;
      if (dy > 14) {
        const dirX = ((pts[0].x + pts[1].x) * 0.5 - (pts[0].startX + pts[1].startX) * 0.5) / 100;
        triggerWind(Math.min(1, dy / 90), dirX);
        twoFingerStartY = avgY;
      }
      return;
    }

    if (gesture.mode === 'shift-wind') {
      const dy = gesture.lastY - y;
      if (dy > 8) {
        triggerWind(Math.min(1, dy / 45), (x - gesture.lastX) / 40);
      }
      gesture.lastX = x;
      gesture.lastY = y;
      return;
    }

    if (e.pointerId !== gesture.pointerId) return;

    if (gesture.mode === 'stone-pending') {
      const dist = Math.hypot(x - gesture.startX, y - gesture.startY);
      if (dist > 10) {
        // Pasa a arrastre cinético
        gesture.mode = 'stone-drag';
        uiState.fractureId = null;
        uiState.fractureProgress = 0;
        foley.stopFractureCharge();
        physics.startDrag(gesture.stoneId, x, y);
      }
      return;
    }

    if (gesture.mode === 'stone-drag') {
      physics.moveDrag(x, y);
      return;
    }

    if (gesture.mode === 'empty-pending') {
      const dist = Math.hypot(x - gesture.startX, y - gesture.startY);
      if (dist > 18) {
        gesture = null;
      }
      return;
    }

    if (gesture.mode === 'mold-growing') {
      gesture.lastX = x;
      gesture.lastY = y;
      uiState.molding.x = x;
      uiState.molding.y = y;

      // Gesto lateral hacia la izquierda (-48px) => Canica Sonora
      if (!gesture.audioStarted && x - gesture.startX <= -48) {
        gesture.audioStarted = true;
        uiState.molding.isAudioMode = true;
        uiState.molding.material = 'cobalt';
        uiState.molding.recordElapsed = 0;
        uiState.molding.livePeaks = [];
        foley.stopMoldTone();

        try {
          await foley.startVoiceRecording(
            (elapsed, level, peaks) => {
              if (uiState.molding.active && uiState.molding.isAudioMode) {
                uiState.molding.recordElapsed = elapsed;
                uiState.molding.livePeaks = peaks.slice(-48);
              }
            },
            () => {
              // Auto-stop a los 6.0s
              if (gesture && gesture.mode === 'mold-growing' && gesture.audioStarted) {
                const gx = gesture.lastX;
                const gy = gesture.lastY;
                gesture = null;
                finalizeAudioMarble(gx, gy);
              }
            }
          );
        } catch {
          // Fallback limpio si no hay micrófono disponible
          uiState.molding.isAudioMode = false;
          uiState.molding.material = 'ochre';
          gesture.audioStarted = false;
          foley.startMoldTone();
          ui.showStatus('Micrófono no disponible · manteniendo moldeo sólido');
        }
      }
    }
  });

  const handlePointerEnd = async (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2 && gesture?.mode === 'two-finger-wind') {
      gesture = null;
      twoFingerStartY = null;
      return;
    }

    if (!gesture || e.pointerId !== gesture.pointerId) {
      if (gesture?.mode === 'shift-wind') gesture = null;
      return;
    }

    const g = gesture;
    gesture = null;

    if (g.mode === 'stone-drag') {
      physics.endDrag();
      scheduleStonesPersist(500);
      return;
    }

    if (g.mode === 'stone-pending') {
      uiState.fractureId = null;
      uiState.fractureProgress = 0;
      foley.stopFractureCharge();
      if (!g.fractured) {
        const entry = physics.stones.get(g.stoneId);
        if (entry) ui.openSpecimenLens(entry);
      }
      return;
    }

    if (g.mode === 'mold-growing') {
      if (uiState.molding.isAudioMode) {
        await finalizeAudioMarble(g.lastX, g.lastY);
        return;
      }

      const moldSnapshot = { ...uiState.molding };
      uiState.molding.active = false;
      foley.stopMoldTone();
      ui.openMoldComposer(moldSnapshot);
    }
  };

  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);

  // =========================================================================
  // BUCLE PRINCIPAL 60FPS
  // =========================================================================
  let lastFrame = performance.now();
  let lastAgeCheck = performance.now();

  const frame = (now) => {
    const dt = now - lastFrame;
    lastFrame = now;

    // Actualizar progresos de gestos dependientes del tiempo
    if (gesture) {
      if (gesture.mode === 'empty-pending') {
        const elapsed = now - gesture.startedAt;
        if (elapsed >= 350) {
          gesture.mode = 'mold-growing';
          uiState.molding.active = true;
          uiState.molding.isAudioMode = false;
          uiState.molding.x = gesture.lastX;
          uiState.molding.y = gesture.lastY;
          uiState.molding.material = 'ochre';
          uiState.molding.seed = gesture.seed;
          uiState.molding.radius = holdProgressToRadius(0);
          uiState.molding.grams = radiusToGrams('ochre', uiState.molding.radius);
          foley.startMoldTone();
          if (navigator.vibrate) navigator.vibrate(14);
        }
      } else if (gesture.mode === 'mold-growing' && !uiState.molding.isAudioMode) {
        const growElapsed = now - gesture.startedAt - 350;
        const p = Math.min(1, Math.max(0, growElapsed / 2150));
        const r = holdProgressToRadius(p);
        uiState.molding.radius = r;
        uiState.molding.grams = radiusToGrams(uiState.molding.material, r);
        foley.updateMoldTone(p);

        if (now - lastHapticAt > 180) {
          lastHapticAt = now;
          if (navigator.vibrate) navigator.vibrate(Math.round(8 + p * 22));
        }
      } else if (gesture.mode === 'stone-pending' && !gesture.fractured) {
        const elapsed = now - gesture.startedAt;
        if (elapsed >= 220) {
          if (!gesture.chargeStarted) {
            gesture.chargeStarted = true;
            foley.startFractureCharge();
          }
          const p = Math.min(1, (elapsed - 220) / 430);
          uiState.fractureId = gesture.stoneId;
          uiState.fractureProgress = p;
          foley.updateFractureCharge(p);

          if (elapsed >= 650) {
            gesture.fractured = true;
            uiState.fractureId = null;
            uiState.fractureProgress = 0;
            const targetId = gesture.stoneId;
            gesture = null;
            handleFractureStone(targetId);
          }
        }
      }
    }

    physics.step(dt);
    renderer.render(physics, uiState);

    if (now - lastAgeCheck > 30000) {
      lastAgeCheck = now;
      physics.updateAging();
    }

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);

  // =========================================================================
  // REDIMENSIONAMIENTO, PERSISTENCIA AL SALIR Y SERVICE WORKER
  // =========================================================================
  window.addEventListener('resize', () => {
    physics.resize(window.innerWidth, window.innerHeight);
    renderer.resize(window.innerWidth, window.innerHeight);
  });

  const flushOnExit = () => {
    saveAllStones(physics.exportStoneStates()).catch(() => {});
    saveTodaySediment(todaySediment).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushOnExit();
  });
  window.addEventListener('pagehide', flushOnExit);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Utilidades de verificación (sin ensuciar UI de producción)
  window.__GRAVA_DEBUG__ = {
    getMetrics: () => ({
      stoneCount: physics.stones.size,
      totalStoneGrams: physics.getTotalStoneGrams(),
      todaySedimentGrams: todaySediment.totalGrams || 0,
      sandGrains: physics.sandGrains.length,
      sieveOpen: physics.sieveOpen,
      strataCount: strataList.length,
    }),
    ageStone: async (stoneId, hours = 24) => {
      const entry = physics.stones.get(stoneId);
      if (!entry) return false;
      entry.data.createdAt -= hours * 3600000;
      physics.updateAging();
      await saveStone(entry.data);
      return true;
    },
    setSieve: (open) => toggleSieve(open),
  };
}

bootstrap().catch((err) => {
  console.error('GRAVA initialization error:', err);
});
