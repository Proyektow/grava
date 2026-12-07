import {
  COLORS,
  MATERIALS,
  MATERIAL_ORDER,
  formatGeologicalDate,
  getDateKey,
  mulberry32,
} from '../constants/materials.js';

export async function generateLithograph({ strata = [], todaySediment }) {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1. Fondo caliza cruda (#EAE3D2) + textura mineral risográfica pixelada
  ctx.fillStyle = COLORS.limestone;
  ctx.fillRect(0, 0, W, H);

  const imgData = ctx.getImageData(0, 0, W, H);
  const px = imgData.data;
  const rng = mulberry32(20261207);
  for (let i = 0; i < px.length; i += 4) {
    const delta = (rng() - 0.5) * 14;
    px[i] = Math.max(0, Math.min(255, px[i] + delta));
    px[i + 1] = Math.max(0, Math.min(255, px[i + 1] + delta));
    px[i + 2] = Math.max(0, Math.min(255, px[i + 2] + delta));
  }
  ctx.putImageData(imgData, 0, 0);

  // 2. Marco técnico de museo y marcas de registro
  const pad = 46;
  ctx.strokeStyle = COLORS.basalt;
  ctx.lineWidth = 3;
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad + 10, pad + 10, W - (pad + 10) * 2, H - (pad + 10) * 2);

  const drawCross = (cx, cy) => {
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();
  };
  drawCross(pad + 26, pad + 26);
  drawCross(W - pad - 26, pad + 26);
  drawCross(pad + 26, H - pad - 26);
  drawCross(W - pad - 26, H - pad - 26);

  // 3. Cabecera editorial risográfica
  const todayKey = getDateKey();
  ctx.fillStyle = COLORS.basalt;
  ctx.font = '700 18px "Space Mono", monospace';
  ctx.fillText('LAMINA GEOLOGICA · REGISTRO ESTRATIGRAFICO', 88, 114);

  ctx.font = '400 92px "Instrument Serif", Georgia, serif';
  ctx.fillText('GRAVA · Archivo Mineral', 86, 206);

  ctx.beginPath();
  ctx.moveTo(86, 238);
  ctx.lineTo(W - 86, 238);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Unificar capas para dibujar corte estratigráfico acumulado
  const layers = [];
  if (todaySediment && (todaySediment.totalGrams > 0 || todaySediment.ashCount > 0)) {
    layers.push({
      label: `${formatGeologicalDate(todaySediment.dateKey)} · HOY`,
      totalGrams: todaySediment.totalGrams || 0,
      materials: { ...(todaySediment.materials || {}) },
      ashGrams: todaySediment.ashGrams || 0,
      ashCount: todaySediment.ashCount || 0,
      fossilsCount: (todaySediment.fossils || []).length,
    });
  }
  for (const s of strata) {
    layers.push({
      label: s.label || formatGeologicalDate(s.dateKey),
      totalGrams: s.totalGrams || 0,
      materials: { ...(s.materials || {}) },
      ashGrams: s.ashGrams || 0,
      ashCount: s.ashCount || 0,
      fossilsCount: (s.fossils || []).length,
    });
  }

  const totalByMat = { cinnabar: 0, ochre: 0, copper: 0, cobalt: 0, obsidian: 0 };
  let totalFossils = 0;
  let totalAshCount = 0;
  for (const l of layers) {
    for (const k of ['cinnabar', 'ochre', 'copper', 'cobalt']) {
      totalByMat[k] += l.materials?.[k] || 0;
    }
    totalByMat.obsidian += l.ashGrams || 0;
    totalFossils += l.fossilsCount || 0;
    totalAshCount += l.ashCount || 0;
  }
  const grandTotal = Object.values(totalByMat).reduce((a, b) => a + b, 0);

  ctx.font = '700 20px "Space Mono", monospace';
  ctx.fillText(`FECHA: ${formatGeologicalDate(todayKey)} · ${todayKey}`, 88, 276);
  ctx.textAlign = 'right';
  ctx.fillText(`MASA TOTAL: ${grandTotal}g`, W - 88, 276);
  ctx.textAlign = 'left';

  // 4. Escala milimétrica izquierda del corte
  const colX = 148;
  const colY = 318;
  const colW = W - colX - 88;
  const colH = 1040;

  ctx.strokeStyle = COLORS.basalt;
  ctx.fillStyle = COLORS.basalt;
  ctx.font = '400 13px "Space Mono", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  let mm = 0;
  for (let y = colY; y <= colY + colH; y += 20) {
    const major = mm % 100 === 0;
    ctx.beginPath();
    ctx.moveTo(colX - (major ? 22 : 10), y);
    ctx.lineTo(colX, y);
    ctx.lineWidth = major ? 2 : 1;
    ctx.stroke();
    if (major) {
      ctx.fillText(`${String(mm).padStart(3, '0')}`, colX - 28, y);
    }
    mm += 20;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Marco del corte estratigráfico
  ctx.strokeStyle = COLORS.basalt;
  ctx.lineWidth = 3;
  ctx.strokeRect(colX, colY, colW, colH);

  // 5. Dibujar estratos ondulados acumulados
  if (layers.length > 0) {
    const weights = layers.map((l) => Math.max(60, l.totalGrams + l.ashGrams * 0.5 + 45));
    const sumW = weights.reduce((a, b) => a + b, 0);
    let yCur = colY;

    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      const bh = (weights[i] / sumW) * colH;
      const y0 = yCur;
      const isLast = i === layers.length - 1;
      const y1 = isLast ? colY + colH : y0 + bh;

      const waveY = (x, baseY, bIdx) =>
        baseY + Math.sin(x * 0.015 + bIdx * 2.1) * 9 + Math.cos(x * 0.032 + bIdx) * 4;

      ctx.save();
      ctx.beginPath();
      if (i === 0) {
        ctx.moveTo(colX, colY);
        ctx.lineTo(colX + colW, colY);
      } else {
        ctx.moveTo(colX, waveY(colX, y0, i));
        for (let x = colX + 16; x <= colX + colW; x += 16) {
          ctx.lineTo(x, waveY(x, y0, i));
        }
        ctx.lineTo(colX + colW, waveY(colX + colW, y0, i));
      }
      if (isLast) {
        ctx.lineTo(colX + colW, y1);
        ctx.lineTo(colX, y1);
      } else {
        ctx.lineTo(colX + colW, waveY(colX + colW, y1, i + 1));
        for (let x = colX + colW - 16; x >= colX; x -= 16) {
          ctx.lineTo(x, waveY(x, y1, i + 1));
        }
        ctx.lineTo(colX, waveY(colX, y1, i + 1));
      }
      ctx.closePath();

      ctx.fillStyle = COLORS.limestoneDeep;
      ctx.fill();
      ctx.clip();

      // Bandas minerales proporcionales
      const order = ['cinnabar', 'ochre', 'copper', 'cobalt'];
      const matTotal = order.reduce((acc, k) => acc + (layer.materials?.[k] || 0), 0);
      if (matTotal > 0) {
        let sx = colX;
        for (const k of order) {
          const val = layer.materials?.[k] || 0;
          if (val <= 0) continue;
          const sw = (val / matTotal) * colW;
          ctx.fillStyle = MATERIALS[k].color;
          ctx.globalAlpha = 0.88;
          ctx.fillRect(sx, y0 - 20, sw + 1, y1 - y0 + 40);
          sx += sw;
        }
        ctx.globalAlpha = 1;
      }

      // Estriado horizontal risográfico
      ctx.strokeStyle = 'rgba(22, 25, 29, 0.25)';
      ctx.lineWidth = 1.4;
      for (let sy = y0 + 12; sy < y1 - 4; sy += 12) {
        ctx.beginPath();
        for (let x = colX; x <= colX + colW; x += 24) {
          const py = sy + Math.sin(x * 0.02 + sy) * 2.5;
          if (x === colX) ctx.moveTo(x, py);
          else ctx.lineTo(x, py);
        }
        ctx.stroke();
      }

      // Trazos de ceniza volcánica siguiendo la onda del estrato
      if (layer.ashCount > 0) {
        ctx.strokeStyle = COLORS.obsidian || '#18181B';
        ctx.lineWidth = 2.6;
        for (let a = 0; a < Math.min(4, layer.ashCount); a++) {
          const offset = 16 + a * 8;
          ctx.beginPath();
          for (let x = colX; x <= colX + colW; x += 16) {
            const ay = (isLast ? y1 : waveY(x, y1, i + 1)) - offset;
            if (x === colX) ctx.moveTo(x, ay);
            else ctx.lineTo(x, ay);
          }
          ctx.stroke();
        }
      }

      // Etiqueta de estrato impresa
      ctx.fillStyle = COLORS.limestone;
      ctx.fillRect(colX + 18, y0 + 20, 290, 38);
      ctx.strokeStyle = COLORS.basalt;
      ctx.lineWidth = 2;
      ctx.strokeRect(colX + 18, y0 + 20, 290, 38);

      ctx.fillStyle = COLORS.basalt;
      ctx.font = '700 17px "Space Mono", monospace';
      ctx.fillText(`${layer.label} · ${layer.totalGrams}g`, colX + 30, y0 + 45);

      ctx.restore();

      if (i > 0) {
        ctx.beginPath();
        ctx.moveTo(colX, waveY(colX, y0, i));
        for (let x = colX + 16; x <= colX + colW; x += 16) {
          ctx.lineTo(x, waveY(x, y0, i));
        }
        ctx.lineTo(colX + colW, waveY(colX + colW, y0, i));
        ctx.strokeStyle = COLORS.basalt;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }

      yCur = y1;
    }
  }

  // 6. Desglose mineral tipográfico inferior
  const tableY = 1406;
  ctx.fillStyle = COLORS.basalt;
  ctx.font = '400 42px "Instrument Serif", Georgia, serif';
  ctx.fillText('Desglose Mineral Acumulado', 88, tableY);

  ctx.font = '700 16px "Space Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`ESTRATOS: ${layers.length} · FOSILES: ${totalFossils} · CENIZA: ${totalAshCount}`, W - 88, tableY);
  ctx.textAlign = 'left';

  ctx.beginPath();
  ctx.moveTo(88, tableY + 18);
  ctx.lineTo(W - 88, tableY + 18);
  ctx.lineWidth = 2;
  ctx.stroke();

  let rowY = tableY + 62;
  for (const k of MATERIAL_ORDER) {
    const mat = MATERIALS[k];
    const grams = totalByMat[k] || 0;
    const pct = grandTotal > 0 ? Math.round((grams / grandTotal) * 100) : 0;

    ctx.fillStyle = mat.color;
    ctx.fillRect(88, rowY - 22, 26, 26);
    ctx.strokeStyle = COLORS.basalt;
    ctx.lineWidth = 2;
    ctx.strokeRect(88, rowY - 22, 26, 26);

    ctx.fillStyle = COLORS.basalt;
    ctx.font = '700 20px "Space Mono", monospace';
    ctx.fillText(`${mat.pigment.toUpperCase()} — ${mat.name}`, 132, rowY - 2);

    ctx.textAlign = 'right';
    ctx.fillText(`${grams}g (${pct}%)`, W - 88, rowY - 2);
    ctx.textAlign = 'left';

    rowY += 52;
  }

  // 7. Sello técnico inferior
  ctx.beginPath();
  ctx.moveTo(88, H - 142);
  ctx.lineTo(W - 88, H - 142);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = COLORS.basalt;
  ctx.fillRect(88, H - 120, 44, 44);
  ctx.fillStyle = COLORS.brass;
  ctx.fillRect(140, H - 120, 18, 44);

  ctx.fillStyle = COLORS.basalt;
  ctx.font = '700 20px "Space Mono", monospace';
  ctx.fillText('GRAVA · ARCHIVO ESTRATIGRÁFICO', 176, H - 98);
  ctx.font = '400 15px "Space Mono", monospace';
  ctx.fillText('RECIPIENTE GEOLOGICO LOCAL-FIRST · ESCALA 9:16', 176, H - 76);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const dataUrl = canvas.toDataURL('image/png');
  const filename = `grava-litografia-${todayKey}.png`;

  return { dataUrl, blob, filename };
}

export async function shareOrDownloadLithograph({ blob, dataUrl, filename }) {
  try {
    if (blob && navigator.share && navigator.canShare) {
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'GRAVA · Archivo Estratigráfico',
          text: 'Lámina geológica generada en GRAVA.',
        });
        return { shared: true };
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return { shared: false, cancelled: true };
  }

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return { downloaded: true };
}
