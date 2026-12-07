export const COLORS = {
  limestone: '#EAE3D2',
  limestoneDeep: '#E2DAC6',
  basalt: '#16191D',
  lichen: '#6B7F5E',
  brass: '#9E7B3B',
  bone: '#F4EFE4',
  ash: '#2E3136',
};

export const MATERIALS = {
  cinnabar: {
    key: 'cinnabar',
    name: 'Esquirla Urgente',
    pigment: 'Cinabrio',
    color: '#D94126',
    ink: '#EAE3D2',
    density: 0.0019,
    restitution: 0.28,
    friction: 0.58,
    frictionStatic: 0.74,
    isCircle: false,
  },
  ochre: {
    key: 'ochre',
    name: 'Guijarro Idea',
    pigment: 'Ocre',
    color: '#D4A017',
    ink: '#16191D',
    density: 0.0018,
    restitution: 0.24,
    friction: 0.55,
    frictionStatic: 0.7,
    isCircle: false,
  },
  copper: {
    key: 'copper',
    name: 'Bloque Rutina',
    pigment: 'Cobre',
    color: '#2D6E62',
    ink: '#EAE3D2',
    density: 0.0026,
    restitution: 0.16,
    friction: 0.7,
    frictionStatic: 0.86,
    isCircle: false,
  },
  cobalt: {
    key: 'cobalt',
    name: 'Canica Sonora',
    pigment: 'Cobalto',
    color: '#2447A6',
    ink: '#EAE3D2',
    density: 0.0021,
    restitution: 0.46,
    friction: 0.22,
    frictionStatic: 0.3,
    isCircle: true,
  },
  obsidian: {
    key: 'obsidian',
    name: 'Obsidiana de Desahogo',
    pigment: 'Obsidiana',
    color: '#18181B',
    ink: '#EAE3D2',
    density: 0.0022,
    restitution: 0.32,
    friction: 0.45,
    frictionStatic: 0.58,
    isCircle: false,
  },
};

export const MATERIAL_ORDER = ['cinnabar', 'ochre', 'copper', 'cobalt', 'obsidian'];

const MONTHS_ES = [
  'ENE',
  'FEB',
  'MAR',
  'ABR',
  'MAY',
  'JUN',
  'JUL',
  'AGO',
  'SEP',
  'OCT',
  'NOV',
  'DIC',
];

export function getDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatGeologicalDate(dateOrKey = new Date()) {
  let d;
  if (typeof dateOrKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOrKey)) {
    const [y, m, day] = dateOrKey.split('-').map(Number);
    d = new Date(y, m - 1, day);
  } else {
    d = dateOrKey instanceof Date ? dateOrKey : new Date(dateOrKey);
  }
  const dayStr = String(d.getDate()).padStart(2, '0');
  const monthStr = MONTHS_ES[d.getMonth()] || 'ENE';
  return `${dayStr} ${monthStr}`;
}

export function formatTimeHM(timestamp) {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Andrew's monotone chain convex hull guaranteeing strict convexity and CCW order.
 */
export function ensureConvex(points) {
  if (!points || points.length <= 3) return points || [];
  const sorted = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);

  // Recenter around geometric centroid
  let cx = 0;
  let cy = 0;
  for (const p of hull) {
    cx += p.x;
    cy += p.y;
  }
  cx /= hull.length || 1;
  cy /= hull.length || 1;

  return hull.map((p) => ({ x: p.x - cx, y: p.y - cy }));
}

export function generateMineralPolygon(material, radius, seed = 1) {
  const rng = mulberry32(seed);
  if (material === 'cobalt') {
    const pts = [];
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius });
    }
    return pts;
  }

  let count = 7;
  let aspectX = 1;
  let aspectY = 1;
  let minScale = 0.8;
  let maxScale = 1.15;

  if (material === 'cinnabar') {
    count = 5 + Math.floor(rng() * 3); // 5-7 sharp shard vertices
    aspectX = 1.18 + rng() * 0.25;
    aspectY = 0.78 + rng() * 0.16;
    minScale = 0.78;
    maxScale = 1.24;
  } else if (material === 'ochre') {
    count = 11 + Math.floor(rng() * 3); // 11-13 smooth pebble vertices
    aspectX = 1.06 + rng() * 0.14;
    aspectY = 0.9 + rng() * 0.12;
    minScale = 0.9;
    maxScale = 1.08;
  } else if (material === 'copper') {
    count = 6 + Math.floor(rng() * 3); // 6-8 compact blocky facets
    aspectX = 1.05 + rng() * 0.16;
    aspectY = 0.88 + rng() * 0.14;
    minScale = 0.86;
    maxScale = 1.12;
  } else if (material === 'obsidian') {
    count = 5 + Math.floor(rng() * 2); // 5-6 acute volcanic crystal
    aspectX = 1.32 + rng() * 0.28;
    aspectY = 0.68 + rng() * 0.14;
    minScale = 0.8;
    maxScale = 1.28;
  }

  const pts = [];
  const baseRot = rng() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const step = (Math.PI * 2) / count;
    const angle = baseRot + i * step + (rng() - 0.5) * step * 0.22;
    const radialScale = minScale + rng() * (maxScale - minScale);
    pts.push({
      x: Math.cos(angle) * radius * aspectX * radialScale,
      y: Math.sin(angle) * radius * aspectY * radialScale,
    });
  }

  let hull = ensureConvex(pts);
  if (hull.length < 4) {
    // Fallback strictly convex pentagon if jitter collapsed too many points
    hull = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      hull.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.85 });
    }
  }
  return hull;
}

export function polygonArea(verts) {
  let area = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) * 0.5;
}

export function radiusToGrams(material, radius) {
  const mat = MATERIALS[material] || MATERIALS.ochre;
  const densityFactor = mat.density / 0.0018;
  return Math.max(12, Math.round(Math.pow(radius / 18, 2) * 24 * densityFactor));
}

export function holdProgressToRadius(progress01) {
  const clamped = Math.max(0, Math.min(1, progress01));
  return 20 + clamped * 26; // 20px .. 46px
}
