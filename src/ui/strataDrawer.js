import {
  COLORS,
  MATERIALS,
  MATERIAL_ORDER,
  formatGeologicalDate,
  formatTimeHM,
  mulberry32,
  radiusToGrams,
} from '../constants/materials.js';
import { getAudioBlob } from '../storage/strataDB.js';

export class StrataUI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.isDebugMode =
      Boolean(import.meta?.env?.DEV) ||
      (typeof window !== 'undefined' && window.location.search.includes('debug'));

    // Elements
    this.statusEl = document.getElementById('status-stamp');
    this.statusTimer = null;

    // Mold Composer
    this.composerEl = document.getElementById('mold-composer');
    this.composerMatLabel = document.getElementById('composer-material-label');
    this.composerMassEl = document.getElementById('composer-mass');
    this.composerInput = document.getElementById('composer-input');
    this.composerCount = document.getElementById('composer-count');
    this.composerDropBtn = document.getElementById('composer-drop');
    this.composerCancelBtn = document.getElementById('composer-cancel');
    this.pigmentDots = Array.from(document.querySelectorAll('.pigment-dot'));
    this.moldContext = null;

    // Specimen Lens
    this.lensEl = document.getElementById('specimen-lens');
    this.lensKicker = document.getElementById('lens-kicker');
    this.lensTitle = document.getElementById('lens-title');
    this.lensStats = document.getElementById('lens-stats');
    this.lensCrustNote = document.getElementById('lens-crust-note');
    this.lensBody = document.getElementById('lens-body');
    this.lensCloseBtn = document.getElementById('lens-close');
    this.lensFractureBtn = document.getElementById('lens-fracture-btn');
    this.lensSplitBtn = document.getElementById('lens-split-btn');
    this.lensAgeBtn = document.getElementById('lens-age-btn');
    this.activeLensStoneId = null;

    // Strata Drawer
    this.drawerEl = document.getElementById('strata-drawer');
    this.drawerCloseBtn = document.getElementById('drawer-close');
    this.drawerPullHandle = document.getElementById('drawer-pull-handle');
    this.drawerTotalEl = document.getElementById('drawer-total-grams');
    this.btnCompactToday = document.getElementById('btn-compact-today');
    this.btnLithograph = document.getElementById('btn-lithograph');
    this.btnClearDemo = document.getElementById('btn-clear-demo');
    this.strataCanvas = document.getElementById('strata-canvas');
    this.strataCtx = this.strataCanvas.getContext('2d');
    this.needleRail = document.getElementById('needle-rail');
    this.needleCursor = document.getElementById('needle-cursor');
    this.needleReadout = document.getElementById('needle-readout');
    this.fossilsDateEl = document.getElementById('fossils-date');
    this.fossilsMassEl = document.getElementById('fossils-mass');
    this.fossilsBreakdownEl = document.getElementById('fossils-breakdown');
    this.fossilsListEl = document.getElementById('fossils-list');

    // Lithograph Sheet
    this.lithoSheet = document.getElementById('lithograph-sheet');
    this.lithoPreview = document.getElementById('litho-preview');
    this.lithoCloseBtn = document.getElementById('litho-close');
    this.lithoDownloadBtn = document.getElementById('litho-download');
    this.lithoShareBtn = document.getElementById('litho-share');
    this.currentLithograph = null;

    this.isDrawerOpen = false;
    this.layers = [];
    this.layerRects = [];
    this.selectedLayerIndex = 0;
    this.isNeedleDragging = false;

    this._bindEvents();
  }

  _bindEvents() {
    // Composer
    this.composerInput.addEventListener('input', () => {
      const len = this.composerInput.value.length;
      this.composerCount.textContent = `${len}/90`;
    });

    this.composerInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this._submitMold();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeMoldComposer(true);
      }
    });

    this.pigmentDots.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mat = btn.dataset.material;
        this._selectComposerMaterial(mat);
      });
    });

    this.composerDropBtn.addEventListener('click', () => this._submitMold());
    this.composerCancelBtn.addEventListener('click', () => this.closeMoldComposer(true));

    // Specimen Lens
    this.lensCloseBtn.addEventListener('click', () => this.closeSpecimenLens());
    this.lensFractureBtn.addEventListener('click', () => {
      if (this.activeLensStoneId && this.callbacks.onFractureRequest) {
        const id = this.activeLensStoneId;
        this.callbacks.onFractureRequest(id);
      }
    });
    this.lensSplitBtn.addEventListener('click', () => {
      if (this.activeLensStoneId && this.callbacks.onSplitRequest) {
        const id = this.activeLensStoneId;
        this.closeSpecimenLens();
        this.callbacks.onSplitRequest(id);
      }
    });
    this.lensAgeBtn.addEventListener('click', () => {
      if (this.activeLensStoneId && this.callbacks.onDebugAgeRequest) {
        this.callbacks.onDebugAgeRequest(this.activeLensStoneId);
      }
    });

    // Strata Drawer
    this.drawerCloseBtn.addEventListener('click', () => this.closeStrataDrawer());
    this.drawerPullHandle.addEventListener('click', () => this.closeStrataDrawer());
    this.btnCompactToday.addEventListener('click', () => {
      if (this.callbacks.onCompactToday) this.callbacks.onCompactToday();
    });
    this.btnLithograph.addEventListener('click', () => {
      if (this.callbacks.onRequestLithograph) this.callbacks.onRequestLithograph();
    });
    this.btnClearDemo.addEventListener('click', () => {
      if (this.callbacks.onClearDemo) this.callbacks.onClearDemo();
    });

    // Canvas click para elegir estrato directamente
    this.strataCanvas.addEventListener('pointerdown', (e) => {
      const rect = this.strataCanvas.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const idx = this._findLayerAtY(y);
      if (idx >= 0) {
        this.selectedLayerIndex = idx;
        this._positionNeedleAtLayer(idx);
        this.renderStrataCanvas();
        this._renderFossilsPanel();
      }
    });

    // Aguja Geológica Sonora (arrastre vertical en el carril derecho)
    const handleNeedleMove = (clientY) => {
      const rect = this.needleRail.getBoundingClientRect();
      const relY = Math.max(8, Math.min(rect.height - 8, clientY - rect.top));
      this.needleCursor.style.top = `${relY}px`;

      const idx = this._findLayerAtY(relY);
      if (idx >= 0 && this.layers[idx]) {
        if (idx !== this.selectedLayerIndex) {
          this.selectedLayerIndex = idx;
          this.renderStrataCanvas();
          this._renderFossilsPanel();
        }
        const layer = this.layers[idx];
        this.needleReadout.hidden = false;
        this.needleReadout.textContent = `${layer.label} · ${layer.totalGrams}g`;
        if (this.callbacks.onNeedleScrub) {
          this.callbacks.onNeedleScrub(layer);
        }
      }
    };

    this.needleRail.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.isNeedleDragging = true;
      this.needleRail.setPointerCapture(e.pointerId);
      if (this.callbacks.onNeedleStart) this.callbacks.onNeedleStart();
      handleNeedleMove(e.clientY);
    });

    this.needleRail.addEventListener('pointermove', (e) => {
      if (!this.isNeedleDragging) return;
      handleNeedleMove(e.clientY);
    });

    const stopNeedle = () => {
      if (!this.isNeedleDragging) return;
      this.isNeedleDragging = false;
      this.needleReadout.hidden = true;
      if (this.callbacks.onNeedleEnd) this.callbacks.onNeedleEnd();
    };
    this.needleRail.addEventListener('pointerup', stopNeedle);
    this.needleRail.addEventListener('pointercancel', stopNeedle);

    // Lithograph Sheet
    this.lithoCloseBtn.addEventListener('click', () => this.closeLithographSheet());
    this.lithoDownloadBtn.addEventListener('click', () => {
      if (this.currentLithograph && this.callbacks.onDownloadLithograph) {
        this.callbacks.onDownloadLithograph(this.currentLithograph);
      }
    });
    this.lithoShareBtn.addEventListener('click', () => {
      if (this.currentLithograph && this.callbacks.onShareLithograph) {
        this.callbacks.onShareLithograph(this.currentLithograph);
      }
    });
  }

  showStatus(message, durationMs = 2400) {
    if (!this.statusEl) return;
    clearTimeout(this.statusTimer);
    this.statusEl.textContent = message;
    this.statusEl.hidden = false;
    this.statusTimer = setTimeout(() => {
      this.statusEl.hidden = true;
    }, durationMs);
  }

  isAnyModalOpen() {
    return (
      !this.composerEl.hidden ||
      !this.lensEl.hidden ||
      this.isDrawerOpen ||
      !this.lithoSheet.hidden
    );
  }

  // =========================================================================
  // MICRO-INPUT EDITORIAL (TRAS MOLDEO TÁCTIL)
  // =========================================================================
  openMoldComposer(context) {
    this.closeSpecimenLens();
    this.moldContext = { ...context, material: context.material || 'ochre' };
    this.composerInput.value = '';
    this.composerCount.textContent = '0/90';
    this._selectComposerMaterial(this.moldContext.material);

    // Posicionar en zona segura dentro del viewport
    const vh = window.innerHeight;
    const safeTop = Math.max(115, Math.min(vh * 0.44, context.y || vh * 0.42));
    this.composerEl.style.top = `${safeTop}px`;
    this.composerEl.hidden = false;
    requestAnimationFrame(() => {
      this.composerInput.focus();
    });
  }

  _selectComposerMaterial(material) {
    if (!this.moldContext) return;
    const mat = MATERIALS[material] || MATERIALS.ochre;
    this.moldContext.material = mat.key;
    this.moldContext.grams = radiusToGrams(mat.key, this.moldContext.radius);
    this.composerMatLabel.textContent = `${mat.pigment} · ${mat.name}`;
    this.composerMassEl.textContent = `${this.moldContext.grams}g`;

    this.pigmentDots.forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.material === mat.key);
    });

    if (this.callbacks.onMoldMaterialPreview) {
      this.callbacks.onMoldMaterialPreview(this.moldContext);
    }
  }

  _submitMold() {
    if (!this.moldContext) return;
    const text = this.composerInput.value.trim();
    const payload = {
      ...this.moldContext,
      text: text || MATERIALS[this.moldContext.material].name,
    };
    this.closeMoldComposer(false);
    if (this.callbacks.onMoldCommit) {
      this.callbacks.onMoldCommit(payload);
    }
  }

  closeMoldComposer(cancelled = false) {
    this.composerEl.hidden = true;
    const ctx = this.moldContext;
    this.moldContext = null;
    if (cancelled && ctx && this.callbacks.onMoldCancel) {
      this.callbacks.onMoldCancel(ctx);
    }
  }

  // =========================================================================
  // LUPA DE ESPÉCIMEN
  // =========================================================================
  openSpecimenLens(entry) {
    this.closeMoldComposer(true);
    const { data, ageHours, lichenLevel, hasCrust } = entry;
    this.activeLensStoneId = data.id;

    const mat = MATERIALS[data.material] || MATERIALS.ochre;
    this.lensKicker.textContent = data.isBreccia
      ? `BRECHA TECTÓNICA · ${data.components?.length || 2} PIEZAS`
      : `ESPÉCIMEN · ${mat.pigment.toUpperCase()}`;
    this.lensTitle.textContent = data.isBreccia ? 'Brecha Mineral' : mat.name;

    const ageStr =
      ageHours < 1 ? `${Math.max(1, Math.round(ageHours * 60))}m` : `${Math.floor(ageHours)}h`;
    const stats = [
      `MASA: ${data.grams}g`,
      `HORA: ${formatTimeHM(data.createdAt)}`,
      `EDAD: ${ageStr}`,
    ];
    if (lichenLevel > 0.05) stats.push('LIQUEN ACTIVO');
    if (hasCrust) stats.push('COSTRA 72H');
    this.lensStats.innerHTML = stats.map((s) => `<span>${s}</span>`).join('');

    this.lensCrustNote.hidden = !hasCrust;
    this.lensSplitBtn.hidden = !data.isBreccia;
    this.lensAgeBtn.hidden = !this.isDebugMode;

    // Renderizar contenido (1 piedra o lista de piezas soldadas)
    this.lensBody.innerHTML = '';
    const items =
      data.isBreccia && Array.isArray(data.components) && data.components.length > 0
        ? data.components
        : [data];

    items.forEach((comp) => {
      const compMat = MATERIALS[comp.material] || MATERIALS.ochre;
      const block = document.createElement('div');
      block.className = 'lens-component';
      block.style.borderLeftColor = compMat.color;

      const meta = document.createElement('div');
      meta.className = 'lens-comp-meta';
      meta.textContent = `${compMat.pigment} · ${comp.grams || data.grams}g · ${formatTimeHM(comp.createdAt || data.createdAt)}`;
      block.appendChild(meta);

      const note = document.createElement('p');
      note.className = 'lens-note';
      note.textContent = comp.text || compMat.name;
      block.appendChild(note);

      if (comp.audioId || (Array.isArray(comp.waveform) && comp.waveform.length > 0)) {
        block.appendChild(this._buildAudioPlayerCard(comp));
      }

      this.lensBody.appendChild(block);
    });

    this.lensEl.hidden = false;
  }

  _buildAudioPlayerCard(comp) {
    const card = document.createElement('div');
    card.className = 'lens-audio-card';

    const playBtn = document.createElement('button');
    playBtn.className = 'tech-btn-outline';
    playBtn.type = 'button';
    playBtn.textContent = 'OIR';

    const wave =
      Array.isArray(comp.waveform) && comp.waveform.length > 0
        ? comp.waveform
        : [0.25, 0.65, 0.4, 0.85, 0.55, 0.9, 0.35, 0.7, 0.5, 0.8, 0.4, 0.6];

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'lens-wave-svg');
    svg.setAttribute('viewBox', '0 0 180 28');
    svg.setAttribute('preserveAspectRatio', 'none');

    const bars = 32;
    for (let i = 0; i < bars; i++) {
      const val = wave[Math.floor((i / bars) * wave.length)] || 0.25;
      const h = Math.max(3, val * 22);
      const rect = document.createElementNS(svgNS, 'rect');
      rect.setAttribute('x', String(i * 5.6));
      rect.setAttribute('y', String((28 - h) * 0.5));
      rect.setAttribute('width', '3');
      rect.setAttribute('height', String(h));
      rect.setAttribute('fill', COLORS.basalt);
      svg.appendChild(rect);
    }

    const durLabel = document.createElement('span');
    durLabel.style.fontSize = '10px';
    durLabel.textContent = `${(comp.duration || 2.5).toFixed(1)}s`;

    let isPlaying = false;
    playBtn.addEventListener('click', async () => {
      if (isPlaying) {
        if (this.callbacks.onStopAudio) this.callbacks.onStopAudio();
        isPlaying = false;
        playBtn.textContent = 'OIR';
        return;
      }
      isPlaying = true;
      playBtn.textContent = 'PARAR';
      const rec = comp.audioId ? await getAudioBlob(comp.audioId) : null;
      if (this.callbacks.onPlayAudio) {
        this.callbacks.onPlayAudio(
          rec?.blob || null,
          comp.audioId || comp.id,
          () => {
            isPlaying = false;
            playBtn.textContent = 'OIR';
          }
        );
      }
    });

    card.appendChild(playBtn);
    card.appendChild(svg);
    card.appendChild(durLabel);
    return card;
  }

  closeSpecimenLens() {
    this.lensEl.hidden = true;
    this.activeLensStoneId = null;
    if (this.callbacks.onStopAudio) this.callbacks.onStopAudio();
  }

  // =========================================================================
  // PERSIANA DEL CORTE GEOLÓGICO Y AGUJA SONORA
  // =========================================================================
  openStrataDrawer({ strata, todaySediment }) {
    this.closeMoldComposer(true);
    this.closeSpecimenLens();
    this.refreshStrataData({ strata, todaySediment });
    this.isDrawerOpen = true;
    this.drawerEl.classList.add('is-open');
    this.drawerEl.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => {
      this._resizeStrataCanvas();
      this.renderStrataCanvas();
      this._positionNeedleAtLayer(this.selectedLayerIndex);
    });
  }

  closeStrataDrawer() {
    this.isDrawerOpen = false;
    this.drawerEl.classList.remove('is-open');
    this.drawerEl.setAttribute('aria-hidden', 'true');
    if (this.callbacks.onNeedleEnd) this.callbacks.onNeedleEnd();
    if (this.callbacks.onStopAudio) this.callbacks.onStopAudio();
  }

  refreshStrataData({ strata = [], todaySediment }) {
    const layers = [];
    if (todaySediment) {
      layers.push({
        dateKey: todaySediment.dateKey,
        label: `${formatGeologicalDate(todaySediment.dateKey)} · HOY`,
        totalGrams: todaySediment.totalGrams || 0,
        materials: { ...(todaySediment.materials || {}) },
        ashGrams: todaySediment.ashGrams || 0,
        ashCount: todaySediment.ashCount || 0,
        fossils: [...(todaySediment.fossils || [])],
        isToday: true,
        isDemo: false,
      });
    }
    for (const s of strata) {
      layers.push({
        ...s,
        label: s.label || formatGeologicalDate(s.dateKey),
        isToday: false,
      });
    }

    this.layers = layers;
    const hasDemo = strata.some((s) => s.isDemo);
    this.btnClearDemo.hidden = !hasDemo;

    const totalAll = layers.reduce(
      (acc, l) => acc + (l.totalGrams || 0) + (l.ashGrams || 0),
      0
    );
    this.drawerTotalEl.textContent = `${totalAll}g ACUM.`;

    if (this.selectedLayerIndex >= this.layers.length) {
      this.selectedLayerIndex = 0;
    }

    if (this.isDrawerOpen) {
      this._resizeStrataCanvas();
      this.renderStrataCanvas();
      this._positionNeedleAtLayer(this.selectedLayerIndex);
    }
    this._renderFossilsPanel();
  }

  _resizeStrataCanvas() {
    const rect = this.strataCanvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.strataCanvas.width = Math.round(rect.width * dpr);
    this.strataCanvas.height = Math.round(rect.height * dpr);
    this.strataCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _findLayerAtY(y) {
    for (let i = 0; i < this.layerRects.length; i++) {
      const r = this.layerRects[i];
      if (y >= r.y0 && y <= r.y1) return i;
    }
    if (this.layerRects.length > 0) {
      return y < this.layerRects[0].y0 ? 0 : this.layerRects.length - 1;
    }
    return -1;
  }

  _positionNeedleAtLayer(idx) {
    const r = this.layerRects[idx];
    if (!r) return;
    const midY = (r.y0 + r.y1) * 0.5;
    this.needleCursor.style.top = `${midY}px`;
  }

  renderStrataCanvas() {
    const ctx = this.strataCtx;
    const rect = this.strataCanvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    if (w < 10 || h < 10) return;

    ctx.fillStyle = COLORS.limestone;
    ctx.fillRect(0, 0, w, h);

    this.layerRects = [];
    const n = this.layers.length;
    if (n === 0) return;

    // Alturas proporcionales a masa (con mínimo legible de 44px)
    const weights = this.layers.map((l) => Math.max(45, (l.totalGrams || 0) + (l.ashGrams || 0) * 0.4 + 35));
    const sumW = weights.reduce((a, b) => a + b, 0);

    let yCursor = 0;
    for (let i = 0; i < n; i++) {
      const layer = this.layers[i];
      const bandH = Math.max(42, (weights[i] / sumW) * h);
      const y0 = yCursor;
      const y1 = i === n - 1 ? h : Math.min(h, y0 + bandH);
      this.layerRects.push({ y0, y1 });

      this._drawStratumBand(ctx, layer, i, i === n - 1, w, y0, y1, i === this.selectedLayerIndex);
      yCursor = y1;
    }
  }

  _drawStratumBand(ctx, layer, idx, isLast, w, y0, y1, isSelected) {
    const bh = y1 - y0;
    const wave = (x, baseY, boundaryIdx) =>
      baseY + Math.sin(x * 0.03 + boundaryIdx * 1.9) * 3.5 + Math.cos(x * 0.07 + boundaryIdx) * 1.5;

    ctx.save();
    ctx.beginPath();
    if (idx === 0) {
      ctx.moveTo(0, 0);
      ctx.lineTo(w, 0);
    } else {
      ctx.moveTo(0, wave(0, y0, idx));
      for (let x = 12; x <= w; x += 16) {
        ctx.lineTo(x, wave(x, y0, idx));
      }
      ctx.lineTo(w, wave(w, y0, idx));
    }
    if (isLast) {
      ctx.lineTo(w, y1);
      ctx.lineTo(0, y1);
    } else {
      ctx.lineTo(w, wave(w, y1, idx + 1));
      for (let x = w - 12; x >= 0; x -= 16) {
        ctx.lineTo(x, wave(x, y1, idx + 1));
      }
      ctx.lineTo(0, wave(0, y1, idx + 1));
    }
    ctx.closePath();

    ctx.fillStyle = layer.isToday ? COLORS.limestone : COLORS.limestoneDeep;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // Franjas de color proporcionales a minerales fracturados ese día
    const mats = layer.materials || {};
    const order = ['cinnabar', 'ochre', 'copper', 'cobalt'];
    const totalMat = order.reduce((acc, k) => acc + (mats[k] || 0), 0);

    if (totalMat > 0) {
      let xStart = 0;
      for (const k of order) {
        const val = mats[k] || 0;
        if (val <= 0) continue;
        const segW = (val / totalMat) * w;
        ctx.fillStyle = MATERIALS[k].color;
        ctx.globalAlpha = isSelected ? 0.92 : 0.7;
        ctx.fillRect(xStart, y0 - 10, segW + 1, bh + 20);
        xStart += segW;
      }
      ctx.globalAlpha = 1;
    }

    // Textura estriada horizontal risográfica
    ctx.strokeStyle = 'rgba(22, 25, 29, 0.22)';
    ctx.lineWidth = 1;
    for (let sy = y0 + 7; sy < y1 - 3; sy += 7) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 18) {
        const py = sy + Math.sin(x * 0.04 + sy * 0.1) * 1.5;
        if (x === 0) ctx.moveTo(x, py);
        else ctx.lineTo(x, py);
      }
      ctx.stroke();
    }

    // Trazos de ceniza de obsidiana siguiendo la onda del estrato
    if (layer.ashCount > 0) {
      ctx.strokeStyle = COLORS.obsidian || '#18181B';
      ctx.lineWidth = 1.6;
      const lines = Math.min(4, layer.ashCount);
      for (let k = 0; k < lines; k++) {
        const offset = 8 + k * 4.5;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 12) {
          const ay = (isLast ? y1 : wave(x, y1, idx + 1)) - offset;
          if (x === 0) ctx.moveTo(x, ay);
          else ctx.lineTo(x, ay);
        }
        ctx.stroke();
      }
    }

    // Sello tipográfico legible dentro de una etiqueta papel caliza
    ctx.fillStyle = COLORS.limestone;
    ctx.fillRect(10, y0 + 9, 174, 22);
    ctx.strokeStyle = COLORS.basalt;
    ctx.lineWidth = isSelected ? 1.8 : 1;
    ctx.strokeRect(10, y0 + 9, 174, 22);

    ctx.fillStyle = COLORS.basalt;
    ctx.font = '700 10px "Space Mono", monospace';
    ctx.textBaseline = 'middle';
    const tag = `${layer.label} · ${layer.totalGrams}g${layer.isDemo ? ' [DEMO]' : ''}`;
    ctx.fillText(tag, 16, y0 + 20);

    ctx.restore();

    // Borde superior ondulado de contacto entre estratos
    ctx.beginPath();
    if (idx > 0) {
      ctx.moveTo(0, wave(0, y0, idx));
      for (let x = 12; x <= w; x += 16) {
        ctx.lineTo(x, wave(x, y0, idx));
      }
      ctx.lineTo(w, wave(w, y0, idx));
      ctx.strokeStyle = COLORS.basalt;
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.stroke();
    }

    if (isSelected) {
      ctx.strokeStyle = COLORS.basalt;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderFossilsPanel() {
    const layer = this.layers[this.selectedLayerIndex];
    if (!layer) {
      this.fossilsDateEl.textContent = 'SIN ESTRATOS';
      this.fossilsMassEl.textContent = '0g';
      this.fossilsBreakdownEl.innerHTML = '';
      this.fossilsListEl.innerHTML = '';
      return;
    }

    this.fossilsDateEl.textContent = `${layer.label}${layer.isDemo ? ' · MUESTRA' : ''}`;
    this.fossilsMassEl.textContent = `${layer.totalGrams}g${layer.ashGrams ? ` + ${layer.ashGrams}g CENIZA` : ''}`;

    // Desglose por mineral
    this.fossilsBreakdownEl.innerHTML = '';
    for (const k of MATERIAL_ORDER) {
      const val = k === 'obsidian' ? layer.ashGrams || 0 : layer.materials?.[k] || 0;
      if (val <= 0) continue;
      const chip = document.createElement('span');
      chip.className = 'breakdown-chip';
      const sw = document.createElement('span');
      sw.className = 'breakdown-swatch';
      sw.style.backgroundColor = MATERIALS[k].color;
      const txt = document.createElement('span');
      txt.textContent = `${MATERIALS[k].pigment.toUpperCase()} ${val}g`;
      chip.appendChild(sw);
      chip.appendChild(txt);
      this.fossilsBreakdownEl.appendChild(chip);
    }

    // Lista de fósiles
    this.fossilsListEl.innerHTML = '';
    const fossils = layer.fossils || [];
    if (fossils.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'fossil-item';
      empty.textContent = layer.ashCount
        ? `Solo ceniza volcánica (${layer.ashCount} descargas de obsidiana sin rastro textual).`
        : 'Sin fósiles sedimentados aún en este estrato.';
      this.fossilsListEl.appendChild(empty);
      return;
    }

    for (const f of fossils) {
      const mat = MATERIALS[f.material] || MATERIALS.ochre;
      const li = document.createElement('li');
      li.className = 'fossil-item';
      li.style.borderLeftColor = mat.color;

      const meta = document.createElement('div');
      meta.className = 'fossil-item-meta';
      meta.textContent = `${mat.pigment.toUpperCase()} · ${f.grams}g · ${formatTimeHM(f.fracturedAt || f.createdAt)}`;
      li.appendChild(meta);

      const textDiv = document.createElement('div');
      textDiv.textContent = f.text || mat.name;
      li.appendChild(textDiv);

      if (f.audioId || (Array.isArray(f.waveform) && f.waveform.length > 0)) {
        const playBtn = document.createElement('button');
        playBtn.className = 'fossil-audio-btn';
        playBtn.type = 'button';
        playBtn.textContent = 'REPRODUCIR CANICA';
        playBtn.addEventListener('click', async () => {
          const rec = f.audioId ? await getAudioBlob(f.audioId) : null;
          if (this.callbacks.onPlayAudio) {
            playBtn.textContent = 'SONANDO...';
            this.callbacks.onPlayAudio(rec?.blob || null, f.audioId || f.id, () => {
              playBtn.textContent = 'REPRODUCIR CANICA';
            });
          }
        });
        li.appendChild(playBtn);
      }

      this.fossilsListEl.appendChild(li);
    }
  }

  // =========================================================================
  // LÁMINA LITOGRÁFICA 9:16
  // =========================================================================
  openLithographSheet(result) {
    this.currentLithograph = result;
    this.lithoPreview.src = result.dataUrl;
    this.lithoSheet.hidden = false;
  }

  closeLithographSheet() {
    this.lithoSheet.hidden = true;
    this.currentLithograph = null;
  }
}
