import Matter from 'matter-js';
import {
  MATERIALS,
  generateMineralPolygon,
  mulberry32,
  radiusToGrams,
} from '../constants/materials.js';
import { SEDIMENT_BIN_COUNT } from '../storage/strataDB.js';

const { Engine, World, Bodies, Body, Events, Query, Sleeping, Vector } = Matter;

const MAX_ACTIVE_SAND = 110;
const WALL_THICKNESS = 140;

export class VesselPhysics {
  constructor(width, height, callbacks = {}) {
    this.width = Math.max(300, width);
    this.height = Math.max(400, height);
    this.callbacks = callbacks;

    this.engine = Engine.create({
      gravity: { x: 0, y: 1.0, scale: 0.001 },
      positionIterations: 8,
      velocityIterations: 6,
      enableSleeping: false,
    });
    this.world = this.engine.world;

    this.walls = [];
    this.sieveRods = [];
    this.sieveOpen = false;
    this.sieveProgress = 0; // 0 = retraído, 1 = desplegado
    this.sieveY = this.height * 0.48;

    this.stones = new Map(); // id -> { data, body, localVerts, isCircle, ageHours, lichenLevel, hasCrust }
    this.sandGrains = []; // { body, color, radius, age, settleTime }
    this.ephemeralParticles = []; // visual shards, smoke, wind dust, lichen motes, shockwaves

    this.sedimentBins = new Array(SEDIMENT_BIN_COUNT).fill(0);
    this.sedimentMaterials = { cinnabar: 0, ochre: 0, copper: 0, cobalt: 0, obsidian: 0 };
    this.ashCount = 0;

    // Drag state
    this.dragStoneId = null;
    this.dragTarget = { x: 0, y: 0 };
    this.dragVelocity = { x: 0, y: 0 };
    this.lastDragSample = { x: 0, y: 0, time: 0 };

    // Fracture charge state
    this.fractureTargetId = null;
    this.fractureProgress = 0;

    // Queued world mutations from collisionStart
    this.pendingWelds = [];
    this.pendingShatters = [];
    this.pendingCrustSheds = [];

    this._buildWalls();
    this._bindCollisions();
  }

  _buildWalls() {
    if (this.walls.length > 0) {
      World.remove(this.world, this.walls);
      this.walls = [];
    }
    const w = this.width;
    const h = this.height;
    const t = WALL_THICKNESS;
    const half = t * 0.5;
    const opts = {
      isStatic: true,
      label: 'vessel-wall',
      restitution: 0.25,
      friction: 0.6,
      frictionStatic: 0.8,
    };

    const floor = Bodies.rectangle(w * 0.5, h + half - 2, w + t * 2, t, opts);
    const ceiling = Bodies.rectangle(w * 0.5, -half + 2, w + t * 2, t, opts);
    const left = Bodies.rectangle(-half + 2, h * 0.5, t, h + t * 2, opts);
    const right = Bodies.rectangle(w + half - 2, h * 0.5, t, h + t * 2, opts);

    this.walls = [floor, ceiling, left, right];
    World.add(this.world, this.walls);
  }

  resize(width, height) {
    const newW = Math.max(300, width);
    const newH = Math.max(400, height);
    const scaleX = newW / this.width;
    const scaleY = newH / this.height;
    this.width = newW;
    this.height = newH;
    this.sieveY = this.height * 0.48;

    this._buildWalls();

    // Clamp stones inside new vessel
    for (const entry of this.stones.values()) {
      const r = entry.data.radius || 24;
      const nx = Math.max(r + 6, Math.min(newW - r - 6, entry.body.position.x * scaleX));
      const ny = Math.max(r + 52, Math.min(newH - r - 12, entry.body.position.y * scaleY));
      Body.setPosition(entry.body, { x: nx, y: ny });
      Body.setVelocity(entry.body, { x: 0, y: 0 });
    }

    if (this.sieveOpen) {
      this._rebuildSieveRods(1);
    }
  }

  setSedimentState(sediment) {
    if (!sediment) return;
    if (Array.isArray(sediment.heightBins) && sediment.heightBins.length === SEDIMENT_BIN_COUNT) {
      this.sedimentBins = [...sediment.heightBins];
    } else {
      this.sedimentBins = new Array(SEDIMENT_BIN_COUNT).fill(0);
    }
    this.sedimentMaterials = { ...(sediment.materials || {}) };
    this.ashCount = sediment.ashCount || 0;
  }

  getSedimentHeightAt(x) {
    const idx = Math.max(
      0,
      Math.min(SEDIMENT_BIN_COUNT - 1, Math.floor((x / this.width) * SEDIMENT_BIN_COUNT))
    );
    return Math.min(this.height * 0.28, (this.sedimentBins[idx] || 0) * 0.72);
  }

  loadStones(stoneList) {
    // Clear existing
    for (const entry of this.stones.values()) {
      World.remove(this.world, entry.body);
    }
    this.stones.clear();

    for (const stone of stoneList) {
      this.addStone(stone);
    }
    this.updateAging();
  }

  addStone(stone, spawnVel = null) {
    const mat = MATERIALS[stone.material] || MATERIALS.ochre;
    const radius = stone.radius || 24;
    const x =
      typeof stone.x === 'number'
        ? stone.x
        : Math.max(radius + 16, Math.min(this.width - radius - 16, (stone.xFrac ?? 0.5) * this.width));
    const y =
      typeof stone.y === 'number'
        ? stone.y
        : Math.max(radius + 64, Math.min(this.height - radius - 24, (stone.yFrac ?? 0.3) * this.height));

    const ageHours = Math.max(0, (Date.now() - (stone.createdAt || Date.now())) / 3600000);
    const frictionMult = ageHours >= 24 ? 1.15 : 1.0;

    const commonOpts = {
      label: 'mineral-stone',
      density: mat.density,
      restitution: mat.restitution,
      friction: Math.min(0.98, mat.friction * frictionMult),
      frictionStatic: Math.min(1.0, mat.frictionStatic * frictionMult),
      frictionAir: 0.012,
      slop: 0.02,
    };

    let body;
    let localVerts;
    const isCircle = mat.isCircle && !stone.isBreccia;

    if (isCircle) {
      body = Bodies.circle(x, y, radius, commonOpts);
      localVerts = generateMineralPolygon('cobalt', radius, stone.seed || 1);
    } else {
      const polyVerts =
        stone.customVerts || generateMineralPolygon(stone.material, radius, stone.seed || 1);
      body = Bodies.fromVertices(x, y, [polyVerts], commonOpts);
      if (!body) {
        body = Bodies.circle(x, y, radius, commonOpts);
      }
      localVerts = body.vertices.map((v) => ({
        x: v.x - body.position.x,
        y: v.y - body.position.y,
      }));
    }

    if (stone.angle) {
      Body.setAngle(body, stone.angle);
    }
    if (spawnVel) {
      Body.setVelocity(body, spawnVel);
    }
    body.plugin = { stoneId: stone.id };

    const entry = {
      data: {
        ...stone,
        radius,
        grams: stone.grams || radiusToGrams(stone.material, radius),
      },
      body,
      localVerts,
      isCircle,
      ageHours,
      lichenLevel: ageHours >= 24 ? Math.min(1, (ageHours - 24) / 48) : 0,
      hasCrust: ageHours >= 72 && !stone.crustCracked,
      weldImmuneUntil: performance.now() + 450,
      shatterImmuneUntil: performance.now() + 1200,
      thrownUntil: 0,
    };

    this.stones.set(stone.id, entry);
    World.add(this.world, body);
    return entry;
  }

  updateAging() {
    const now = Date.now();
    for (const entry of this.stones.values()) {
      const ageHours = Math.max(0, (now - (entry.data.createdAt || now)) / 3600000);
      entry.ageHours = ageHours;
      entry.lichenLevel = ageHours >= 24 ? Math.min(1, (ageHours - 24) / 48) : 0;
      entry.hasCrust = ageHours >= 72 && !entry.data.crustCracked;

      const mat = MATERIALS[entry.data.material] || MATERIALS.ochre;
      const mult = ageHours >= 24 ? 1.15 : 1.0;
      entry.body.friction = Math.min(0.98, mat.friction * mult);
      entry.body.frictionStatic = Math.min(1.0, mat.frictionStatic * mult);
    }
  }

  getStoneAt(x, y) {
    const allBodies = Array.from(this.stones.values()).map((s) => s.body);
    const hits = Query.point(allBodies, { x, y });
    if (hits.length > 0) {
      const id = hits[0].plugin?.stoneId;
      return id ? this.stones.get(id) : null;
    }

    // Small 10px touch tolerance for mobile fingers
    let best = null;
    let bestDist = 14;
    for (const entry of this.stones.values()) {
      const dx = entry.body.position.x - x;
      const dy = entry.body.position.y - y;
      const d = Math.hypot(dx, dy) - (entry.data.radius || 22);
      if (d < bestDist) {
        bestDist = d;
        best = entry;
      }
    }
    return best;
  }

  // =========================================================================
  // TAMIZ FÍSICO DE LATÓN (5 varillas horizontales con paso ~55px)
  // =========================================================================
  setSieveOpen(open) {
    this.sieveOpen = Boolean(open);
    if (this.sieveOpen) {
      this._rebuildSieveRods(1);
      // Despertar todas las piedras y evitar solape inicial sobre las varillas
      const sy = this.sieveY;
      for (const entry of this.stones.values()) {
        const r = entry.data.radius || 24;
        if (Math.abs(entry.body.position.y - sy) < r + 8) {
          Body.setPosition(entry.body, {
            x: entry.body.position.x,
            y: sy - r - 10,
          });
        }
        Body.setVelocity(entry.body, {
          x: entry.body.velocity.x + (Math.random() - 0.5) * 0.4,
          y: entry.body.velocity.y - 0.5,
        });
      }
    } else {
      if (this.sieveRods.length > 0) {
        World.remove(this.world, this.sieveRods);
        this.sieveRods = [];
      }
      // Dejar caer todo con estrépito mineral
      for (const entry of this.stones.values()) {
        Sleeping.set(entry.body, false);
        Body.setVelocity(entry.body, {
          x: entry.body.velocity.x + (Math.random() - 0.5) * 0.6,
          y: entry.body.velocity.y + 0.8,
        });
      }
    }
  }

  _rebuildSieveRods(progress = 1) {
    if (this.sieveRods.length > 0) {
      World.remove(this.world, this.sieveRods);
      this.sieveRods = [];
    }
    if (progress <= 0.05) return;

    // 5 varillas estáticas dejando 4 vanos interiores de 56px y 2 vanos laterales de 46px
    // Así pasan guijarros pequeños y Canicas Sonoras (<=48px) y se retienen piedras medianas/grandes (>=58px)
    const innerGap = 56;
    const edgeGap = 46;
    const rodW = Math.max(12, (this.width - innerGap * 4 - edgeGap * 2) / 5);
    const rodH = 11;
    const y = this.sieveY;

    const rods = [];
    let cursorX = edgeGap + rodW * 0.5;
    for (let i = 0; i < 5; i++) {
      const rod = Bodies.rectangle(cursorX, y, rodW, rodH, {
        isStatic: true,
        label: 'sieve-rod',
        chamfer: { radius: 4 },
        restitution: 0.35,
        friction: 0.25,
        frictionStatic: 0.3,
      });
      rods.push(rod);
      cursorX += rodW + innerGap;
    }

    this.sieveRods = rods;
    World.add(this.world, this.sieveRods);
  }

  // =========================================================================
  // ARRASTRE CINÉTICO
  // =========================================================================
  startDrag(stoneId, x, y) {
    const entry = this.stones.get(stoneId);
    if (!entry) return;
    this.dragStoneId = stoneId;
    this.dragTarget = { x, y };
    this.dragVelocity = { x: 0, y: 0 };
    this.lastDragSample = { x, y, time: performance.now() };
    entry.thrownUntil = performance.now() + 2400;
  }

  moveDrag(x, y) {
    if (!this.dragStoneId) return;
    const now = performance.now();
    const entry = this.stones.get(this.dragStoneId);
    if (entry) entry.thrownUntil = now + 2400;
    const dt = Math.max(4, now - this.lastDragSample.time);
    const vx = ((x - this.lastDragSample.x) / dt) * 16.667;
    const vy = ((y - this.lastDragSample.y) / dt) * 16.667;

    this.dragVelocity = {
      x: this.dragVelocity.x * 0.45 + vx * 0.55,
      y: this.dragVelocity.y * 0.45 + vy * 0.55,
    };
    this.lastDragSample = { x, y, time: now };
    this.dragTarget = { x, y };
  }

  endDrag() {
    if (!this.dragStoneId) return;
    const entry = this.stones.get(this.dragStoneId);
    if (entry) {
      entry.thrownUntil = performance.now() + 2400;
      const cappedVx = Math.max(-28, Math.min(28, this.dragVelocity.x));
      const cappedVy = Math.max(-28, Math.min(28, this.dragVelocity.y));
      Body.setVelocity(entry.body, { x: cappedVx, y: cappedVy });
    }
    this.dragStoneId = null;
  }

  // =========================================================================
  // COLISIONES: OBSIDIANA CINÉTICA, FUSIÓN TECTÓNICA, COSTRA Y AUDIO FOLEY
  // =========================================================================
  _bindCollisions() {
    Events.on(this.engine, 'collisionStart', (event) => {
      const now = performance.now();
      for (const pair of event.pairs) {
        const { bodyA, bodyB } = pair;
        const labelA = bodyA.label;
        const labelB = bodyB.label;

        // Ignorar colisiones internas de granos de arena entre sí para rendimiento
        if (labelA === 'sand-grain' && labelB === 'sand-grain') continue;

        const idA = bodyA.plugin?.stoneId;
        const idB = bodyB.plugin?.stoneId;
        const entryA = idA ? this.stones.get(idA) : null;
        const entryB = idB ? this.stones.get(idB) : null;

        // Velocidad efectiva considerando el arrastre manual activo
        const velA =
          idA && idA === this.dragStoneId
            ? {
                x: Math.abs(this.dragVelocity.x) > Math.abs(bodyA.velocity.x) ? this.dragVelocity.x : bodyA.velocity.x,
                y: Math.abs(this.dragVelocity.y) > Math.abs(bodyA.velocity.y) ? this.dragVelocity.y : bodyA.velocity.y,
              }
            : bodyA.velocity;

        const velB =
          idB && idB === this.dragStoneId
            ? {
                x: Math.abs(this.dragVelocity.x) > Math.abs(bodyB.velocity.x) ? this.dragVelocity.x : bodyB.velocity.x,
                y: Math.abs(this.dragVelocity.y) > Math.abs(bodyB.velocity.y) ? this.dragVelocity.y : bodyB.velocity.y,
              }
            : bodyB.velocity;

        const relSpeed = Math.hypot(velA.x - velB.x, velA.y - velB.y);
        const contactPt =
          pair.contacts && pair.contacts[0] && pair.contacts[0].vertex
            ? { x: pair.contacts[0].vertex.x, y: pair.contacts[0].vertex.y }
            : entryA && entryB
              ? {
                  x: (bodyA.position.x + bodyB.position.x) * 0.5,
                  y: (bodyA.position.y + bodyB.position.y) * 0.5,
                }
              : {
                  x: (entryA || entryB)?.body.position.x || this.width * 0.5,
                  y: (entryA || entryB)?.body.position.y || this.height * 0.5,
                };

        // 1. Obsidiana contra pared con alta velocidad => estallido cinético
        if (entryA && entryA.data.material === 'obsidian' && !entryA.data.isBreccia && labelB === 'vessel-wall') {
          const isThrown = now <= entryA.thrownUntil;
          if (now > entryA.shatterImmuneUntil && ((isThrown && relSpeed >= 10.0) || relSpeed >= 17.5)) {
            this.pendingShatters.push({ id: entryA.data.id, point: contactPt, speed: relSpeed });
            continue;
          }
        }
        if (entryB && entryB.data.material === 'obsidian' && !entryB.data.isBreccia && labelA === 'vessel-wall') {
          const isThrown = now <= entryB.thrownUntil;
          if (now > entryB.shatterImmuneUntil && ((isThrown && relSpeed >= 10.0) || relSpeed >= 17.5)) {
            this.pendingShatters.push({ id: entryB.data.id, point: contactPt, speed: relSpeed });
            continue;
          }
        }

        // 2. Fusión tectónica (si el usuario arrastra una piedra y la golpea fuerte contra otra)
        if (
          entryA &&
          entryB &&
          (idA === this.dragStoneId || idB === this.dragStoneId) &&
          relSpeed >= 8.5 &&
          now > entryA.weldImmuneUntil &&
          now > entryB.weldImmuneUntil
        ) {
          this.pendingWelds.push({ idA, idB, point: contactPt });
          continue;
        }

        // 3. Costra calcárea (>=72h): golpe >= 6.0 la desprende
        if (entryA && entryA.hasCrust && relSpeed >= 6.0 && labelB !== 'sand-grain') {
          this.pendingCrustSheds.push({ id: entryA.data.id, point: contactPt });
        }
        if (entryB && entryB.hasCrust && relSpeed >= 6.0 && labelA !== 'sand-grain') {
          this.pendingCrustSheds.push({ id: entryB.data.id, point: contactPt });
        }

        // 4. Audio Foley modal
        if (labelA === 'sand-grain' || labelB === 'sand-grain') continue;

        const matA =
          labelA === 'sieve-rod'
            ? 'brass'
            : labelA === 'vessel-wall'
              ? 'wall'
              : entryA?.data.material || 'ochre';
        const matB =
          labelB === 'sieve-rod'
            ? 'brass'
            : labelB === 'vessel-wall'
              ? 'wall'
              : entryB?.data.material || 'ochre';

        const pairKey = `${Math.min(bodyA.id, bodyB.id)}-${Math.max(bodyA.id, bodyB.id)}`;
        if (this.callbacks.onCollision) {
          this.callbacks.onCollision(matA, matB, relSpeed, bodyA.mass, bodyB.mass, pairKey);
        }
      }
    });
  }

  _processPendingEvents() {
    // Desprender costra calcárea
    if (this.pendingCrustSheds.length > 0) {
      const seen = new Set();
      for (const item of this.pendingCrustSheds) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        const entry = this.stones.get(item.id);
        if (entry && entry.hasCrust) {
          entry.hasCrust = false;
          entry.data.crustCracked = true;
          this._spawnCrustFlakes(entry.body.position.x, entry.body.position.y);
          if (this.callbacks.onCrustShed) {
            this.callbacks.onCrustShed(entry.data, item.point);
          }
        }
      }
      this.pendingCrustSheds.length = 0;
    }

    // Estallido cinético de Obsidiana
    if (this.pendingShatters.length > 0) {
      const seen = new Set();
      for (const item of this.pendingShatters) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        this._executeObsidianShatter(item.id, item.point);
      }
      this.pendingShatters.length = 0;
    }

    // Fusión tectónica (Brecha Mineral)
    if (this.pendingWelds.length > 0) {
      const used = new Set();
      for (const item of this.pendingWelds) {
        if (used.has(item.idA) || used.has(item.idB)) continue;
        if (this.stones.has(item.idA) && this.stones.has(item.idB)) {
          used.add(item.idA);
          used.add(item.idB);
          this._executeTectonicWeld(item.idA, item.idB, item.point);
        }
      }
      this.pendingWelds.length = 0;
    }
  }

  _executeObsidianShatter(stoneId, impactPoint) {
    const entry = this.stones.get(stoneId);
    if (!entry) return;
    if (this.dragStoneId === stoneId) this.dragStoneId = null;

    const pos = { x: entry.body.position.x, y: entry.body.position.y };
    const stoneData = entry.data;
    World.remove(this.world, entry.body);
    this.stones.delete(stoneId);

    // Esquirlas negras afiladas y humo negro efímero (1.5s)
    for (let i = 0; i < 24; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 8.5;
      this.ephemeralParticles.push({
        kind: 'obsidian-shard',
        x: pos.x + (Math.random() - 0.5) * 14,
        y: pos.y + (Math.random() - 0.5) * 14,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 1.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        size: 3 + Math.random() * 5,
        age: 0,
        life: 0.75 + Math.random() * 0.55,
      });
    }
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 2.2;
      this.ephemeralParticles.push({
        kind: 'obsidian-smoke',
        x: pos.x + (Math.random() - 0.5) * 18,
        y: pos.y + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 0.9,
        size: 8 + Math.random() * 14,
        age: 0,
        life: 1.2 + Math.random() * 0.3, // se desvanece en <= 1.5s
      });
    }

    if (this.callbacks.onObsidianShatter) {
      this.callbacks.onObsidianShatter(stoneData, impactPoint || pos);
    }
  }

  _executeTectonicWeld(idA, idB, point) {
    const entryA = this.stones.get(idA);
    const entryB = this.stones.get(idB);
    if (!entryA || !entryB) return;

    if (this.dragStoneId === idA || this.dragStoneId === idB) {
      this.dragStoneId = null;
    }

    const a = entryA.data;
    const b = entryB.data;
    const pos = {
      x: (entryA.body.position.x + entryB.body.position.x) * 0.5,
      y: (entryA.body.position.y + entryB.body.position.y) * 0.5,
    };

    World.remove(this.world, [entryA.body, entryB.body]);
    this.stones.delete(idA);
    this.stones.delete(idB);

    const toComponents = (st) => {
      if (st.isBreccia && Array.isArray(st.components) && st.components.length > 0) {
        return st.components.map((c) => ({ ...c }));
      }
      return [
        {
          id: st.id,
          material: st.material,
          text: st.text,
          grams: st.grams,
          radius: st.radius,
          seed: st.seed,
          createdAt: st.createdAt,
          audioId: st.audioId || null,
          waveform: st.waveform || null,
          duration: st.duration || 0,
        },
      ];
    };

    const components = [...toComponents(a), ...toComponents(b)];
    const dominant = a.grams >= b.grams ? a : b;
    const secondary = a.grams >= b.grams ? b : a;
    const combinedRadius = Math.min(50, Math.sqrt(a.radius * a.radius + b.radius * b.radius) * 0.84);
    const totalGrams = a.grams + b.grams;

    const breccia = {
      id: `breccia-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      material: dominant.material,
      secondaryMaterial: secondary.material,
      text: `${components.length} piezas soldadas`,
      grams: totalGrams,
      radius: combinedRadius,
      seed: ((a.seed || 11) ^ (b.seed || 37)) >>> 0,
      x: pos.x,
      y: pos.y,
      angle: entryA.body.angle,
      createdAt: Math.min(a.createdAt, b.createdAt),
      crustCracked: Boolean(a.crustCracked && b.crustCracked),
      audioId: dominant.audioId || secondary.audioId || null,
      waveform: dominant.waveform || secondary.waveform || null,
      isBreccia: true,
      seamAngle: Math.atan2(
        entryB.body.position.y - entryA.body.position.y,
        entryB.body.position.x - entryA.body.position.x
      ),
      components,
    };

    const weldedEntry = this.addStone(breccia, { x: 0, y: -1.5 });
    weldedEntry.weldImmuneUntil = performance.now() + 750;

    // Destello sísmico de tinta
    this.ephemeralParticles.push({
      kind: 'weld-flash',
      x: point.x || pos.x,
      y: point.y || pos.y,
      radius: 10,
      maxRadius: combinedRadius * 2.5,
      age: 0,
      life: 0.36,
    });

    if (this.callbacks.onTectonicWeld) {
      this.callbacks.onTectonicWeld(breccia, pos);
    }
  }

  splitBreccia(stoneId) {
    const entry = this.stones.get(stoneId);
    if (!entry || !entry.data.isBreccia || !Array.isArray(entry.data.components)) {
      return null;
    }

    const cx = entry.body.position.x;
    const cy = entry.body.position.y;
    const comps = entry.data.components;

    World.remove(this.world, entry.body);
    this.stones.delete(stoneId);

    const restored = [];
    const n = comps.length;
    for (let i = 0; i < n; i++) {
      const c = comps[i];
      const ang = (i / n) * Math.PI * 2;
      const offsetR = 18;
      const stone = {
        id: c.id || `stone-${Date.now()}-${i}`,
        material: c.material,
        text: c.text || '',
        grams: c.grams || 40,
        radius: c.radius || 24,
        seed: c.seed || 1000 + i * 77,
        x: Math.max(30, Math.min(this.width - 30, cx + Math.cos(ang) * offsetR)),
        y: Math.max(70, Math.min(this.height - 30, cy + Math.sin(ang) * offsetR)),
        angle: ang,
        createdAt: c.createdAt || Date.now(),
        crustCracked: false,
        audioId: c.audioId || null,
        waveform: c.waveform || null,
        duration: c.duration || 0,
        isBreccia: false,
        components: null,
      };
      this.addStone(stone, { x: Math.cos(ang) * 3.5, y: Math.sin(ang) * 3.5 - 1.5 });
      restored.push(stone);
    }

    return restored;
  }

  // =========================================================================
  // FRACTURA EN ARENA FÍSICA CON POOLING INTELIGENTE
  // =========================================================================
  fractureStone(stoneId) {
    const entry = this.stones.get(stoneId);
    if (!entry) return { ok: false };

    if (entry.hasCrust) {
      return { ok: false, blockedByCrust: true, stone: entry.data };
    }

    if (this.dragStoneId === stoneId) this.dragStoneId = null;

    const pos = { x: entry.body.position.x, y: entry.body.position.y };
    const stone = entry.data;
    const r = stone.radius || 24;

    World.remove(this.world, entry.body);
    this.stones.delete(stoneId);

    // Determinar paleta de granos
    const palette = [];
    if (stone.isBreccia && Array.isArray(stone.components)) {
      for (const c of stone.components) {
        palette.push((MATERIALS[c.material] || MATERIALS.ochre).color);
      }
    } else {
      palette.push((MATERIALS[stone.material] || MATERIALS.ochre).color);
    }

    // 35-50 partículas físicas de arena
    const count = Math.min(50, Math.max(35, Math.round(32 + r * 0.4)));
    const rng = mulberry32((stone.seed || 42) + (Date.now() & 0xffff));

    for (let i = 0; i < count; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = rng() * r * 0.65;
      const gx = Math.max(8, Math.min(this.width - 8, pos.x + Math.cos(ang) * dist));
      const gy = Math.max(36, Math.min(this.height - 8, pos.y + Math.sin(ang) * dist));
      const grainRadius = 2.2 + rng() * 1.4;

      const grain = Bodies.circle(gx, gy, grainRadius, {
        label: 'sand-grain',
        density: 0.0014,
        restitution: 0.12,
        friction: 0.72,
        frictionStatic: 0.85,
        frictionAir: 0.015,
        collisionFilter: {
          group: -1, // no colisionar granos entre sí para mantener 60fps estables
        },
      });

      const burstSpd = 1.6 + rng() * 4.8;
      Body.setVelocity(grain, {
        x: Math.cos(ang) * burstSpd,
        y: Math.sin(ang) * burstSpd - 1.4,
      });

      this.sandGrains.push({
        body: grain,
        color: palette[i % palette.length],
        radius: grainRadius,
        age: 0,
        settleTime: 0,
      });
      World.add(this.world, grain);
    }

    this._enforceSandPoolLimit();

    // Calcular mapa de masas y fósiles para archivar en el día
    const materialMassMap = { cinnabar: 0, ochre: 0, copper: 0, cobalt: 0, obsidian: 0 };
    const fossilsToAdd = [];
    const now = Date.now();

    if (stone.isBreccia && Array.isArray(stone.components)) {
      for (const c of stone.components) {
        const g = c.grams || 30;
        materialMassMap[c.material] = (materialMassMap[c.material] || 0) + g;
        fossilsToAdd.push({
          id: c.id || `${stone.id}-${fossilsToAdd.length}`,
          material: c.material,
          text: c.text || 'Espécimen sin inscripción',
          grams: g,
          createdAt: c.createdAt || stone.createdAt,
          fracturedAt: now,
          audioId: c.audioId || null,
          waveform: c.waveform || null,
          duration: c.duration || 0,
        });
      }
    } else {
      materialMassMap[stone.material] = (materialMassMap[stone.material] || 0) + stone.grams;
      fossilsToAdd.push({
        id: stone.id,
        material: stone.material,
        text: stone.text || 'Espécimen sin inscripción',
        grams: stone.grams,
        createdAt: stone.createdAt,
        fracturedAt: now,
        audioId: stone.audioId || null,
        waveform: stone.waveform || null,
        duration: stone.duration || 0,
      });
    }

    return {
      ok: true,
      stone,
      pos,
      fossilsToAdd,
      materialMassMap,
    };
  }

  _enforceSandPoolLimit() {
    while (this.sandGrains.length > MAX_ACTIVE_SAND) {
      const oldest = this.sandGrains.shift();
      this._depositGrainToBins(oldest);
      World.remove(this.world, oldest.body);
    }
  }

  _depositGrainToBins(grain) {
    const x = grain.body.position.x;
    const centerBin = Math.max(
      0,
      Math.min(SEDIMENT_BIN_COUNT - 1, Math.floor((x / this.width) * SEDIMENT_BIN_COUNT))
    );
    const delta = 1.65;
    this.sedimentBins[centerBin] = Math.min(180, (this.sedimentBins[centerBin] || 0) + delta);
    if (centerBin > 0) {
      this.sedimentBins[centerBin - 1] = Math.min(
        180,
        (this.sedimentBins[centerBin - 1] || 0) + delta * 0.45
      );
    }
    if (centerBin < SEDIMENT_BIN_COUNT - 1) {
      this.sedimentBins[centerBin + 1] = Math.min(
        180,
        (this.sedimentBins[centerBin + 1] || 0) + delta * 0.45
      );
    }
    if (this.callbacks.onSandSettled) {
      this.callbacks.onSandSettled(this.sedimentBins);
    }
  }

  _spawnCrustFlakes(x, y) {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 4.2;
      this.ephemeralParticles.push({
        kind: 'crust-flake',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 1.2,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 0.2,
        size: 3 + Math.random() * 3.5,
        age: 0,
        life: 0.65,
      });
    }
  }

  // =========================================================================
  // VIENTO, GRAVEDAD Y SACUDIDA
  // =========================================================================
  applyWindGust(strength01 = 0.75, dirX = 0) {
    const s = Math.max(0.2, Math.min(1.2, strength01));

    // Piedras ligeras ruedan o se elevan brevemente; pesadas apenas vibran
    for (const entry of this.stones.values()) {
      const m = Math.max(1.2, entry.body.mass);
      const lift = (0.0042 * s) / Math.pow(m, 0.75);
      const swirlX = (dirX * 0.5 + (Math.random() - 0.5) * 1.4) * lift * 0.65;
      Body.applyForce(entry.body, entry.body.position, { x: swirlX, y: -lift });

      // Desprender partículas de musgo de piedras envejecidas
      if (entry.lichenLevel > 0.1 && Math.random() < 0.7) {
        this.ephemeralParticles.push({
          kind: 'lichen-mote',
          x: entry.body.position.x + (Math.random() - 0.5) * entry.data.radius,
          y: entry.body.position.y + (Math.random() - 0.5) * entry.data.radius,
          vx: (Math.random() - 0.5) * 3.0 + dirX * 2.0,
          vy: -1.8 - Math.random() * 2.5,
          size: 2.2 + Math.random() * 2.2,
          age: 0,
          life: 1.0,
        });
      }
    }

    // Arena física activa se arremolina
    for (const g of this.sandGrains) {
      const swirl = (Math.random() - 0.5) * 0.0014 * s + dirX * 0.0008 * s;
      Body.applyForce(g.body, g.body.position, { x: swirl, y: -0.0016 * s });
      g.settleTime = 0;
    }

    // Levantar polvo de sedimento del fondo en remolino visual
    const dustCount = Math.round(14 + s * 16);
    for (let i = 0; i < dustCount; i++) {
      const px = Math.random() * this.width;
      const py = this.height - this.getSedimentHeightAt(px) - 4;
      this.ephemeralParticles.push({
        kind: 'wind-dust',
        x: px,
        y: py,
        vx: (Math.random() - 0.5) * 4.0 + dirX * 2.8,
        vy: -(2.2 + Math.random() * 4.5 * s),
        size: 1.8 + Math.random() * 2.2,
        age: 0,
        life: 0.9 + Math.random() * 0.5,
      });
    }
  }

  setGravity(gx, gy) {
    this.engine.gravity.x = Math.max(-1.4, Math.min(1.4, gx));
    this.engine.gravity.y = Math.max(-1.2, Math.min(1.5, gy));
  }

  applyShake(intensity = 1.0) {
    const s = Math.max(0.3, Math.min(2.0, intensity));
    for (const entry of this.stones.values()) {
      Body.setVelocity(entry.body, {
        x: entry.body.velocity.x + (Math.random() - 0.5) * 7 * s,
        y: entry.body.velocity.y - (2.5 + Math.random() * 4) * s,
      });
    }
    for (const g of this.sandGrains) {
      Body.setVelocity(g.body, {
        x: g.body.velocity.x + (Math.random() - 0.5) * 6 * s,
        y: g.body.velocity.y - (2 + Math.random() * 4) * s,
      });
      g.settleTime = 0;
    }
  }

  // =========================================================================
  // PASO DE SIMULACIÓN A 60FPS
  // =========================================================================
  step(dtMs) {
    const dt = Math.min(dtMs, 33.333);
    const dtSec = dt / 1000;

    // Control suave de arrastre manual
    if (this.dragStoneId) {
      const entry = this.stones.get(this.dragStoneId);
      if (entry) {
        const dx = this.dragTarget.x - entry.body.position.x;
        const dy = this.dragTarget.y - entry.body.position.y;
        Body.setVelocity(entry.body, {
          x: Math.max(-32, Math.min(32, dx * 0.36)),
          y: Math.max(-32, Math.min(32, dy * 0.36)),
        });
        Body.setAngularVelocity(entry.body, entry.body.angularVelocity * 0.7);
      }
    }

    Engine.update(this.engine, dt);
    this._processPendingEvents();

    // Limpieza e integración de arena asentada en sedimento del fondo
    for (let i = this.sandGrains.length - 1; i >= 0; i--) {
      const g = this.sandGrains[i];
      g.age += dtSec;
      const spd = Math.hypot(g.body.velocity.x, g.body.velocity.y);
      const floorY = this.height - this.getSedimentHeightAt(g.body.position.x) - 14;

      if (g.body.position.y >= floorY && spd < 0.4) {
        g.settleTime += dtSec;
      } else {
        g.settleTime = Math.max(0, g.settleTime - dtSec * 0.5);
      }

      if (g.settleTime >= 0.75 || g.age >= 4.5) {
        this._depositGrainToBins(g);
        World.remove(this.world, g.body);
        this.sandGrains.splice(i, 1);
      }
    }

    // Actualizar partículas visuales efímeras
    for (let i = this.ephemeralParticles.length - 1; i >= 0; i--) {
      const p = this.ephemeralParticles[i];
      p.age += dtSec;
      if (p.age >= p.life) {
        this.ephemeralParticles.splice(i, 1);
        continue;
      }
      if (p.kind === 'weld-flash') {
        p.radius = p.maxRadius * (p.age / p.life);
      } else if (p.kind === 'obsidian-smoke') {
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.96;
        p.vy -= 0.02;
        p.size += 0.25;
      } else {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.kind === 'wind-dust' || p.kind === 'lichen-mote' ? 0.04 : 0.18;
        p.vx *= 0.985;
        if (typeof p.rot === 'number') p.rot += p.vrot || 0;
      }
    }

    // Animar progreso visual del tamiz
    const targetSieve = this.sieveOpen ? 1 : 0;
    this.sieveProgress += (targetSieve - this.sieveProgress) * Math.min(1, dtSec * 12);
    if (Math.abs(targetSieve - this.sieveProgress) < 0.005) {
      this.sieveProgress = targetSieve;
    }
  }

  exportStoneStates() {
    const out = [];
    for (const entry of this.stones.values()) {
      out.push({
        ...entry.data,
        xFrac: entry.body.position.x / this.width,
        yFrac: entry.body.position.y / this.height,
        angle: entry.body.angle,
      });
    }
    return out;
  }

  getTotalStoneGrams() {
    let total = 0;
    for (const entry of this.stones.values()) {
      total += entry.data.grams || 0;
    }
    return total;
  }
}
