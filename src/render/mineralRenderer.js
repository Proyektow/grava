import { COLORS, MATERIALS, generateMineralPolygon, mulberry32 } from '../constants/materials.js';
import { SEDIMENT_BIN_COUNT } from '../storage/strataDB.js';

export class MineralRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = 390;
    this.height = 844;
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width, height) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = Math.max(300, width);
    this.height = Math.max(400, height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  render(physics, uiState = {}) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Fondo caliza cruda
    ctx.fillStyle = COLORS.limestone;
    ctx.fillRect(0, 0, w, h);

    // 2. Marcas milimétricas en el margen izquierdo (probeta de laboratorio)
    this._drawLaboratoryScale(ctx, w, h);

    // 3. Curva orgánica de sedimento del fondo del día
    this._drawBottomSediment(ctx, w, h, physics);

    // 4. Tamiz físico de latón (detrás o en plano técnico del vaso)
    if (physics.sieveProgress > 0.01) {
      this._drawBrassSieve(ctx, w, physics.sieveY, physics.sieveProgress);
    }

    // 5. Granos de arena física activa
    for (const g of physics.sandGrains) {
      ctx.beginPath();
      ctx.arc(g.body.position.x, g.body.position.y, g.radius, 0, Math.PI * 2);
      ctx.fillStyle = g.color;
      ctx.fill();
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = COLORS.basalt;
      ctx.stroke();
    }

    // 6. Piedras minerales
    const nowSec = performance.now() / 1000;
    for (const entry of physics.stones.values()) {
      const isFracturing = uiState.fractureId === entry.data.id;
      const fracProg = isFracturing ? uiState.fractureProgress || 0 : 0;
      const isPlaying = uiState.playingAudioId && uiState.playingAudioId === entry.data.audioId;
      const playProg = isPlaying ? uiState.playingProgress || 0 : 0;
      this._drawStone(ctx, entry, fracProg, isPlaying, playProg, nowSec);
    }

    // 7. Partículas efímeras (esquirlas obsidiana, humo negro, polvo viento, destello sísmico)
    this._drawEphemeralParticles(ctx, physics.ephemeralParticles);

    // 8. Moldeo táctil activo bajo el dedo
    if (uiState.molding && uiState.molding.active) {
      this._drawMoldingPreview(ctx, uiState.molding, nowSec);
    }

    ctx.restore();
  }

  _drawLaboratoryScale(ctx, w, h) {
    ctx.save();
    ctx.strokeStyle = 'rgba(22, 25, 29, 0.22)';
    ctx.fillStyle = 'rgba(22, 25, 29, 0.34)';
    ctx.font = '400 8px "Space Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;

    let mm = 0;
    for (let y = h - 18; y >= 56; y -= 8) {
      const isMajor = mm % 40 === 0;
      const len = isMajor ? 11 : mm % 16 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(len, y);
      ctx.stroke();
      if (isMajor && mm > 0) {
        ctx.fillText(String(mm).padStart(3, '0'), 14, y);
      }
      mm += 8;
    }

    // Línea sutil de borde de probeta derecha
    ctx.beginPath();
    ctx.moveTo(w - 1, 52);
    ctx.lineTo(w - 1, h - 12);
    ctx.strokeStyle = 'rgba(22, 25, 29, 0.08)';
    ctx.stroke();
    ctx.restore();
  }

  _drawBottomSediment(ctx, w, h, physics) {
    const bins = physics.sedimentBins;
    if (!bins || bins.length === 0) return;

    const maxH = Math.max(...bins);
    if (maxH <= 0.5 && (physics.ashCount || 0) === 0) return;

    const n = bins.length;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * w;
      const binH = Math.min(h * 0.28, (bins[i] || 0) * 0.72 + (maxH > 0.5 ? 4 : 0));
      pts.push({ x, y: h - binH });
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) * 0.5;
      const yc = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(w, pts[pts.length - 1].y);
    ctx.lineTo(w, h);
    ctx.closePath();

    // Relleno base caliza oscura / ocre arenisca
    ctx.fillStyle = COLORS.limestoneDeep;
    ctx.fill();

    // Recortar para pintar franjas minerales proporcionales del día + ceniza de obsidiana
    ctx.save();
    ctx.clip();
    const mats = physics.sedimentMaterials || {};
    const order = ['copper', 'ochre', 'cinnabar', 'cobalt'];
    const total = order.reduce((acc, k) => acc + (mats[k] || 0), 0);

    if (total > 0) {
      let curY = h;
      const bandMax = Math.max(12, maxH * 0.75);
      for (const k of order) {
        const frac = (mats[k] || 0) / total;
        if (frac <= 0) continue;
        const bh = Math.max(3, bandMax * frac);
        ctx.fillStyle = MATERIALS[k].color;
        ctx.globalAlpha = 0.84;
        ctx.fillRect(0, curY - bh, w, bh);
        curY -= bh;
      }
      ctx.globalAlpha = 1;
    }

    // Trazos microscópicos de ceniza si hubo obsidiana desahogada
    if (physics.ashCount > 0) {
      ctx.strokeStyle = COLORS.obsidian || '#18181B';
      ctx.lineWidth = 1.2;
      const ashLines = Math.min(8, physics.ashCount);
      for (let i = 0; i < ashLines; i++) {
        const yOff = h - 4 - i * 3.5;
        ctx.beginPath();
        ctx.moveTo(0, yOff);
        for (let x = 0; x <= w; x += 28) {
          ctx.lineTo(x, yOff + Math.sin(x * 0.04 + i) * 1.5);
        }
        ctx.stroke();
      }
    }

    // Punteado grabado tipo arena
    ctx.fillStyle = 'rgba(22, 25, 29, 0.25)';
    const rng = mulberry32(8191);
    const dotCount = Math.min(180, Math.round(maxH * 2.4));
    for (let i = 0; i < dotCount; i++) {
      const dx = rng() * w;
      const dy = h - rng() * Math.max(8, maxH * 0.7);
      ctx.fillRect(dx, dy, 1.5, 1.5);
    }
    ctx.restore();

    // Trazo superior de tinta basalto
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) * 0.5;
      const yc = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(w, pts[pts.length - 1].y);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = COLORS.basalt;
    ctx.stroke();

    ctx.restore();
  }

  _drawBrassSieve(ctx, w, y, progress) {
    ctx.save();

    // Línea de cota técnica punteada
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.moveTo(22, y);
    ctx.lineTo(w - 22, y);
    ctx.strokeStyle = 'rgba(158, 123, 59, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);

    const innerGap = 56;
    const edgeGap = 46;
    const rodW = Math.max(12, (w - innerGap * 4 - edgeGap * 2) / 5);
    const rodH = 11;
    const slideOffset = (1 - progress) * (w * 0.9);

    let cursorX = edgeGap + rodW * 0.5 + slideOffset;
    for (let i = 0; i < 5; i++) {
      const rx = cursorX - rodW * 0.5;
      const ry = y - rodH * 0.5;

      // Barra sólida de latón envejecido (cero gradientes)
      ctx.fillStyle = COLORS.brass;
      ctx.fillRect(rx, ry, rodW, rodH);

      // Brillo mecánico plano superior de 1.5px y línea de grabado interna
      ctx.fillStyle = '#C2A05A';
      ctx.fillRect(rx + 1.5, ry + 1.5, Math.max(0, rodW - 3), 2);

      // Remaches laterales
      ctx.fillStyle = COLORS.basalt;
      ctx.fillRect(rx + 3, y - 1, 2, 2);
      if (rodW > 20) {
        ctx.fillRect(rx + rodW - 5, y - 1, 2, 2);
      }

      // Contorno nítido de 1.5px
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = COLORS.basalt;
      ctx.strokeRect(rx, ry, rodW, rodH);

      cursorX += rodW + innerGap;
    }

    ctx.restore();
  }

  _drawStone(ctx, entry, fractureProgress, isPlaying, playProgress, nowSec) {
    const { data, body, localVerts, isCircle, lichenLevel, hasCrust } = entry;
    const r = data.radius || 24;

    // Vibración creciente si está cargando fractura
    let jx = 0;
    let jy = 0;
    if (fractureProgress > 0) {
      const amp = 1.5 + fractureProgress * 5.5;
      jx = Math.sin(nowSec * 68) * amp;
      jy = Math.cos(nowSec * 53) * amp;
    }

    ctx.save();
    ctx.translate(body.position.x + jx, body.position.y + jy);
    ctx.rotate(body.angle);

    // Definir ruta geométrica exacta
    const buildPath = () => {
      ctx.beginPath();
      if (isCircle) {
        ctx.arc(0, 0, r, 0, Math.PI * 2);
      } else {
        ctx.moveTo(localVerts[0].x, localVerts[0].y);
        for (let i = 1; i < localVerts.length; i++) {
          ctx.lineTo(localVerts[i].x, localVerts[i].y);
        }
        ctx.closePath();
      }
    };

    // Relleno base + veta mineral procedural dentro de clip
    buildPath();
    if (data.material === 'cobalt' && !data.isBreccia) {
      ctx.fillStyle = 'rgba(36, 71, 166, 0.86)';
    } else {
      ctx.fillStyle = (MATERIALS[data.material] || MATERIALS.ochre).color;
    }
    ctx.fill();

    ctx.save();
    buildPath();
    ctx.clip();

    if (data.isBreccia && data.secondaryMaterial) {
      // Brecha bicolor: dividir en dos sectores tectónicos
      const secAngle = (data.seamAngle || 0.4) - body.angle;
      ctx.save();
      ctx.rotate(secAngle);
      ctx.fillStyle = (MATERIALS[data.secondaryMaterial] || MATERIALS.copper).color;
      ctx.fillRect(-r * 2, 0, r * 4, r * 2.5);
      this._drawMineralTexture(ctx, data.secondaryMaterial, r, (data.seed || 1) + 99);
      ctx.restore();
    }

    this._drawMineralTexture(ctx, data.material, r, data.seed || 1, data.waveform, isPlaying, playProgress);

    // Costura tectónica dorada/tinta en Brechas
    if (data.isBreccia) {
      const seamAng = (data.seamAngle || 0.4) - body.angle;
      ctx.save();
      ctx.rotate(seamAng);
      ctx.beginPath();
      ctx.moveTo(-r * 1.4, 0);
      for (let sx = -r * 1.1; sx <= r * 1.1; sx += 9) {
        const sy = Math.sin(sx * 0.35 + (data.seed || 1)) * 3.5;
        ctx.lineTo(sx, sy);
      }
      ctx.lineTo(r * 1.4, 0);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = COLORS.brass;
      ctx.stroke();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = COLORS.basalt;
      ctx.stroke();
      ctx.restore();
    }

    // Grietas geométricas en tiempo real al mantener pulsado para fracturar
    if (fractureProgress > 0) {
      this._drawFractureCracks(ctx, r, fractureProgress, data.seed || 7);
    }

    ctx.restore();

    // Costra calcárea >=72h (borde doble irregular caliza + trazo quebrado)
    if (hasCrust) {
      buildPath();
      ctx.lineWidth = 5;
      ctx.strokeStyle = COLORS.bone;
      ctx.stroke();

      buildPath();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = COLORS.basalt;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Contorno técnico principal de 1.5px basalto
    buildPath();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.basalt;
    ctx.stroke();

    // Liquen procedural >24h brotando en los vértices
    if (lichenLevel > 0.02) {
      this._drawProceduralLichen(ctx, localVerts, isCircle, r, lichenLevel, data.seed || 1);
    }

    // Inscripción tipográfica sutil sobre la piedra (evita saturar en piezas muy chicas)
    if (r >= 20 && !isCircle && data.text) {
      ctx.save();
      // Mantener texto legible sin quedar boca abajo
      const normAngle = Math.atan2(Math.sin(body.angle), Math.cos(body.angle));
      if (Math.abs(normAngle) > Math.PI * 0.5) {
        ctx.rotate(Math.PI);
      }
      const matObj = MATERIALS[data.material] || MATERIALS.ochre;
      ctx.fillStyle = data.material === 'ochre' ? COLORS.basalt : COLORS.bone;
      ctx.font = '700 8px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const maxChars = Math.max(4, Math.floor(r * 0.34));
      const label = data.isBreccia
        ? `${data.components?.length || 2}× BRECHA`
        : data.text.length > maxChars
          ? `${data.text.slice(0, maxChars - 1)}…`
          : data.text;
      ctx.fillText(label.toUpperCase(), 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawMineralTexture(ctx, material, r, seed, waveform = null, isPlaying = false, playProgress = 0) {
    const rng = mulberry32(seed);
    ctx.save();

    if (material === 'cinnabar') {
      // Rayado diagonal seco tipo grabado + vetas oscuras
      ctx.strokeStyle = 'rgba(22, 25, 29, 0.22)';
      ctx.lineWidth = 1;
      for (let d = -r * 2; d <= r * 2; d += 6) {
        ctx.beginPath();
        ctx.moveTo(d, -r * 1.6);
        ctx.lineTo(d - r * 1.1, r * 1.6);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(22, 25, 29, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, -r * 0.2);
      ctx.lineTo(0, r * 0.12);
      ctx.lineTo(r * 0.85, -r * 0.35);
      ctx.stroke();
    } else if (material === 'ochre') {
      // Anillos sedimentarios concéntricos y punteado arenisca
      ctx.strokeStyle = 'rgba(22, 25, 29, 0.18)';
      ctx.lineWidth = 1;
      for (let rad = r * 0.35; rad < r * 1.2; rad += 6) {
        ctx.beginPath();
        ctx.ellipse(r * 0.12, -r * 0.08, rad, rad * 0.72, 0.3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(22, 25, 29, 0.28)';
      for (let i = 0; i < 18; i++) {
        ctx.fillRect((rng() - 0.5) * r * 1.6, (rng() - 0.5) * r * 1.6, 1.4, 1.4);
      }
    } else if (material === 'copper') {
      // Tramado cruzado de exfoliación mineral
      ctx.strokeStyle = 'rgba(234, 227, 210, 0.18)';
      ctx.lineWidth = 1;
      for (let d = -r * 1.8; d <= r * 1.8; d += 7) {
        ctx.beginPath();
        ctx.moveTo(-r * 1.6, d);
        ctx.lineTo(r * 1.6, d * 0.85);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(22, 25, 29, 0.28)';
      for (let d = -r * 1.8; d <= r * 1.8; d += 11) {
        ctx.beginPath();
        ctx.moveTo(d, -r * 1.6);
        ctx.lineTo(d + 5, r * 1.6);
        ctx.stroke();
      }
    } else if (material === 'obsidian') {
      // Facetas concoidales oscuras + destello lineal fino blanco hueso
      ctx.strokeStyle = 'rgba(234, 227, 210, 0.2)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, -r * 0.5);
      ctx.lineTo(0, 0);
      ctx.lineTo(r * 0.9, r * 0.35);
      ctx.stroke();

      // Destello nítido lineal en blanco hueso
      ctx.strokeStyle = COLORS.limestone;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, -r * 0.34);
      ctx.lineTo(r * 0.42, -r * 0.12);
      ctx.stroke();
    } else if (material === 'cobalt') {
      // Arco especular plano de vidrio mineral (cero gradientes)
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, -Math.PI * 0.82, -Math.PI * 0.32);
      ctx.strokeStyle = 'rgba(234, 227, 210, 0.68)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Forma de onda radial real grabada en su interior
      const wave =
        Array.isArray(waveform) && waveform.length > 0
          ? waveform
          : [0.3, 0.7, 0.45, 0.9, 0.5, 0.8, 0.35, 0.6, 0.95, 0.4, 0.75, 0.5];
      const bins = Math.min(36, wave.length);
      const innerR = r * 0.24;
      const maxSpan = r * 0.52;

      ctx.strokeStyle = COLORS.limestone;
      ctx.lineWidth = 1.1;
      for (let i = 0; i < bins; i++) {
        const idx = Math.floor((i / bins) * wave.length);
        const amp = Math.max(0.12, Math.min(1, wave[idx]));
        const ang = (i / bins) * Math.PI * 2;
        const r1 = innerR;
        const r2 = innerR + amp * maxSpan;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
        ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
        ctx.stroke();
      }

      // Centro mecánico y aguja de reproducción
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.limestone;
      ctx.fill();

      if (isPlaying) {
        const needleAng = -Math.PI * 0.5 + playProgress * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(needleAng) * r * 0.88, Math.sin(needleAng) * r * 0.88);
        ctx.strokeStyle = COLORS.cinnabar || '#D94126';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _drawFractureCracks(ctx, r, progress, seed) {
    const rng = mulberry32(seed + 511);
    const branches = 5 + Math.floor(progress * 4);
    ctx.save();
    ctx.strokeStyle = COLORS.limestone;
    ctx.lineWidth = 1.2 + progress * 1.1;

    for (let i = 0; i < branches; i++) {
      const baseAngle = (i / branches) * Math.PI * 2 + rng() * 0.4;
      const reach = r * (0.35 + progress * 0.85);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const midR = reach * 0.52;
      const midA = baseAngle + (rng() - 0.5) * 0.45;
      const mx = Math.cos(midA) * midR;
      const my = Math.sin(midA) * midR;
      ctx.lineTo(mx, my);
      ctx.lineTo(Math.cos(baseAngle) * reach, Math.sin(baseAngle) * reach);
      ctx.stroke();

      if (progress > 0.45) {
        const subA = midA + (rng() > 0.5 ? 0.55 : -0.55);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(subA) * reach * 0.4, my + Math.sin(subA) * reach * 0.4);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawProceduralLichen(ctx, verts, isCircle, r, lichenLevel, seed) {
    const rng = mulberry32(seed + 1337);
    ctx.save();
    ctx.strokeStyle = COLORS.lichen;
    ctx.fillStyle = COLORS.lichen;
    ctx.lineWidth = 1.3;

    const anchorCount = isCircle ? 5 : Math.min(verts.length, 6);
    for (let i = 0; i < anchorCount; i++) {
      if (rng() > 0.35 + lichenLevel * 0.65) continue;
      let vx, vy;
      if (isCircle) {
        const a = (i / anchorCount) * Math.PI * 2 + rng() * 0.5;
        vx = Math.cos(a) * r;
        vy = Math.sin(a) * r;
      } else {
        const pt = verts[i % verts.length];
        vx = pt.x;
        vy = pt.y;
      }
      const len = Math.hypot(vx, vy) || 1;
      const nx = vx / len;
      const ny = vy / len;

      // Filamentos orgánicos hacia el exterior e interior de la arista
      const filLen = (3 + lichenLevel * 7) * (0.7 + rng() * 0.6);
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(vx + nx * filLen, vy + ny * filLen);
      ctx.stroke();

      const branchAng = Math.atan2(ny, nx) + (rng() > 0.5 ? 0.55 : -0.55);
      ctx.beginPath();
      ctx.moveTo(vx + nx * filLen * 0.4, vy + ny * filLen * 0.4);
      ctx.lineTo(
        vx + nx * filLen * 0.4 + Math.cos(branchAng) * filLen * 0.65,
        vy + ny * filLen * 0.4 + Math.sin(branchAng) * filLen * 0.65
      );
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(vx - nx * 1.5, vy - ny * 1.5, 1.4 + lichenLevel * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawEphemeralParticles(ctx, particles) {
    for (const p of particles) {
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;

      if (p.kind === 'obsidian-shard') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.beginPath();
        ctx.moveTo(-p.size, -p.size * 0.4);
        ctx.lineTo(p.size, 0);
        ctx.lineTo(-p.size * 0.3, p.size * 0.6);
        ctx.closePath();
        ctx.fillStyle = '#18181B';
        ctx.fill();
        ctx.strokeStyle = COLORS.limestone;
        ctx.lineWidth = 0.6;
        ctx.stroke();
      } else if (p.kind === 'obsidian-smoke') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(24, 24, 27, ${alpha * 0.38})`;
        ctx.fill();
      } else if (p.kind === 'weld-flash') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.strokeStyle = COLORS.basalt;
        ctx.lineWidth = 2.2 * alpha;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 0.62, 0, Math.PI * 2);
        ctx.strokeStyle = COLORS.brass;
        ctx.lineWidth = 1.6 * alpha;
        ctx.stroke();
      } else if (p.kind === 'crust-flake') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillStyle = COLORS.bone;
        ctx.strokeStyle = COLORS.basalt;
        ctx.lineWidth = 0.9;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size * 0.7);
        ctx.strokeRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size * 0.7);
      } else if (p.kind === 'lichen-mote') {
        ctx.fillStyle = COLORS.lichen;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'wind-dust') {
        ctx.fillStyle = COLORS.basalt;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
      ctx.restore();
    }
  }

  _drawMoldingPreview(ctx, molding, nowSec) {
    const { x, y, radius, grams, material, seed, isAudioMode, recordElapsed, livePeaks } = molding;
    ctx.save();
    ctx.translate(x, y);

    if (isAudioMode) {
      const r = Math.max(22, radius);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(36, 71, 166, 0.88)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = COLORS.basalt;
      ctx.stroke();

      // Anillo sismográfico analógico en tiempo real
      const ringR = r + 14;
      const samples = livePeaks && livePeaks.length > 0 ? livePeaks : [0.2];
      ctx.beginPath();
      const segs = 48;
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2 - Math.PI * 0.5;
        const val = samples[Math.floor((i / segs) * samples.length)] || 0.15;
        const rr = ringR + val * 16 + Math.sin(nowSec * 14 + i) * 1.2;
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = MATERIALS.cobalt.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Etiqueta de tiempo junto al dedo
      ctx.fillStyle = COLORS.basalt;
      ctx.font = '700 11px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`REC ${(recordElapsed || 0).toFixed(1)}s / 6.0s`, 0, -ringR - 20);
    } else {
      const verts = generateMineralPolygon(material || 'ochre', radius, seed || 1);
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) {
        ctx.lineTo(verts[i].x, verts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = (MATERIALS[material] || MATERIALS.ochre).color;
      ctx.globalAlpha = 0.88;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = COLORS.basalt;
      ctx.stroke();

      // Etiqueta de peso real en gramos junto al dedo y pista sutil de gesto lateral
      const labelY = -radius - 22;
      ctx.fillStyle = COLORS.limestone;
      ctx.strokeStyle = COLORS.basalt;
      ctx.lineWidth = 1.2;
      ctx.fillRect(-34, labelY - 11, 68, 18);
      ctx.strokeRect(-34, labelY - 11, 68, 18);

      ctx.fillStyle = COLORS.basalt;
      ctx.font = '700 11px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${grams}g`, 0, labelY - 2);

      ctx.font = '400 8px "Space Mono", monospace';
      ctx.fillStyle = 'rgba(22, 25, 29, 0.7)';
      ctx.fillText('← AUDIO', -radius - 30, 0);
    }

    ctx.restore();
  }
}
