/* Modelo hidráulico simplificado de los dos anillos (caliente y frío), las cajas
 * de solenoides y las chaquetas de F1–F3.
 *
 * Unidades: caudal Q en L/min, carga piezométrica h en m de columna de agua,
 * volúmenes en L, tiempo en s.
 *
 * Supuesto central: el agua es incompresible y las cañerías no tienen inercia
 * apreciable, así que en cada instante los caudales salen de un equilibrio
 * (suma de caudales = 0 en cada nodo). Entre dos cambios de válvula solo cambian
 * lentamente los niveles de los baños.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HydroModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const HOT = 0, COLD = 1;
  const CIRCUIT_NAMES = ["caliente", "fría"];
  const REACTORS = ["F1", "F2", "F3"];
  const EPS = 1e-9; // conductancia mínima (L/min por m) para que ningún nodo quede aislado

  const DEFAULTS = {
    pumpHeadHot: 2.5,     // m, carga a caudal cero de la bomba del baño caliente (supuesto)
    pumpHeadCold: 2.5,    // m, idem baño frío (supuesto)
    pumpMaxFlow: 12,      // L/min a carga cero (supuesto)
    jacketVolume: 0.6,    // L (supuesto para un reactor de 2 L)
    fillTime: 30,         // s, medido: llenado de una chaqueta vacía
    leakForward: 0.05,    // L/h por m de diferencia, solenoide cerrado en su sentido normal
    leakReverseFactor: 3, // la fuga en sentido contrario es este múltiplo de la directa
    purgeOpen: false,     // en fermentación la purga queda cerrada
    checkIn: false,       // antirretorno en las ramas IN (solo línea → caja)
    checkOut: false,      // antirretorno en las ramas OUT (solo caja → línea)
    bathArea: 0.211 * 0.340, // m², cuba de JeioTech RW-1025G (211 x 340 mm)
    bathRimVolume: 0.211 * 0.340 * 0.180 * 1000, // L hasta el borde (≈12,9 L)
    bathInitialVolume: 10, // L, volumen nominal del equipo
    coldBathHeight: 0,    // m, altura de la superficie del baño frío sobre la del caliente
    pipeInnerDiameter: 0.0144, // m, cañería 20 x 2,8 mm
    pipeFeedLength: 2.0,  // m, baño → F3 (y F3 → baño en el retorno)
    pipeSpanLength: 0.6,  // m, entre fermentadores
    pipeEndLength: 0.5,   // m, F1 → codo → F1 (incluye la purga)
  };

  // ---------- Leyes de cada elemento ----------
  // Δh = a·Q + b·Q|Q|  →  Q(Δh) en forma estable, y dQ/dΔh.
  function resistFlow(dh, a, b) {
    if (b <= 0) return [dh / a, 1 / a];
    const q = (2 * dh) / (a + Math.sqrt(a * a + 4 * b * Math.abs(dh)));
    return [q, 1 / (a + 2 * b * Math.abs(q))];
  }

  // Fuga lineal con coeficiente gf en el sentido normal (Δh > 0) y gr en el contrario,
  // con una transición suave de ancho SMOOTH para que Newton no oscile en Δh = 0.
  const SMOOTH = 1e-3; // m
  function smoothLeak(dh, gf, gr) {
    const gm = (gf + gr) / 2, gd = (gf - gr) / 2, r = Math.sqrt(dh * dh + SMOOTH * SMOOTH);
    return [gm * dh + gd * (r - SMOOTH), gm + (gd * dh) / r];
  }

  function pipeCoeffs(length, D) {
    const nu = 1e-6, g = 9.81, f = 0.03;
    const A = (Math.PI / 4) * D * D;
    const aSI = (128 * nu * length) / (Math.PI * g * D ** 4); // m por m³/s
    const bSI = (f * length) / (D * 2 * g * A * A);            // m por (m³/s)²
    return { a: aSI / 6e4, b: bSI / 3.6e9 };
  }

  // ---------- Construcción de la red ----------
  // Nodos con carga desconocida: por circuito P (bomba), S1..S3 (T de ida), R1..R3 (T de retorno);
  // por fermentador Jin (T de los IN) y Jout (T de los OUT).
  const nodeP = (c) => c * 7;
  const nodeS = (c, i) => c * 7 + 1 + i;
  const nodeR = (c, i) => c * 7 + 4 + i;
  const nodeJin = (i) => 14 + i;
  const nodeJout = (i) => 17 + i;
  const N_NODES = 20;
  // Nodos de carga fija (índices negativos).
  const SUCTION = (c) => -1 - c, OUTLET = (c) => -3 - c, JACKET_SINK = -5;

  function buildModel(userParams) {
    const p = Object.assign({}, DEFAULTS, userParams || {});
    const D = p.pipeInnerDiameter;
    const pumpB = (c) => (c === HOT ? p.pumpHeadHot : p.pumpHeadCold) / p.pumpMaxFlow ** 2;

    // Calibración: con la carga media de las bombas, una chaqueta vacía se llena en fillTime.
    // Durante el llenado el agua pasa por bomba + ida + rama IN + entrada de la chaqueta.
    const q1 = (p.jacketVolume / p.fillTime) * 60; // L/min
    const headAvg = (p.pumpHeadHot + p.pumpHeadCold) / 2;
    const feed = pipeCoeffs(p.pipeFeedLength + 2 * p.pipeSpanLength, D);
    const avail = headAvg * (1 - (q1 / p.pumpMaxFlow) ** 2) - (feed.a * q1 + feed.b * q1 * q1);
    if (!(avail > 0)) throw new Error("La bomba no alcanza a llenar la chaqueta en ese tiempo");
    const X = avail / (q1 * q1);
    const branch = { b: 0.6 * X, a: 0.02 * 0.6 * X * q1 }; // manguera + manual + solenoide abierto
    const jacket = { b: 0.4 * X, a: 0.02 * 0.4 * X * q1 }; // mangueras delgadas + chaqueta
    const leakF = p.leakForward / 60;                       // L/min por m
    const leakR = leakF * p.leakReverseFactor;

    const elements = [];
    const add = (e) => { e.id = elements.length; elements.push(e); return e; };
    for (const c of [HOT, COLD]) {
      const tag = CIRCUIT_NAMES[c];
      add({ kind: "pump", c, from: SUCTION(c), to: nodeP(c), H0: c === HOT ? p.pumpHeadHot : p.pumpHeadCold, a: (0.1 * headAvg) / p.pumpMaxFlow, b: pumpB(c), name: `Bomba ${tag}` });
      add({ kind: "pipe", c, seg: "supply", i: 3, from: nodeP(c), to: nodeS(c, 2), ...pipeCoeffs(p.pipeFeedLength, D), name: `Ida ${tag} baño→F3` });
      add({ kind: "pipe", c, seg: "supply", i: 2, from: nodeS(c, 2), to: nodeS(c, 1), ...pipeCoeffs(p.pipeSpanLength, D), name: `Ida ${tag} F3→F2` });
      add({ kind: "pipe", c, seg: "supply", i: 1, from: nodeS(c, 1), to: nodeS(c, 0), ...pipeCoeffs(p.pipeSpanLength, D), name: `Ida ${tag} F2→F1` });
      add({ kind: "purge", c, from: nodeS(c, 0), to: nodeR(c, 0), ...pipeCoeffs(p.pipeEndLength, D), name: `Purga y codo ${tag}` });
      add({ kind: "pipe", c, seg: "return", i: 1, from: nodeR(c, 0), to: nodeR(c, 1), ...pipeCoeffs(p.pipeSpanLength, D), name: `Retorno ${tag} F1→F2` });
      add({ kind: "pipe", c, seg: "return", i: 2, from: nodeR(c, 1), to: nodeR(c, 2), ...pipeCoeffs(p.pipeSpanLength, D), name: `Retorno ${tag} F2→F3` });
      add({ kind: "pipe", c, seg: "return", i: 3, from: nodeR(c, 2), to: OUTLET(c), ...pipeCoeffs(p.pipeFeedLength, D), name: `Retorno ${tag} F3→baño` });
      for (let i = 0; i < 3; i++) {
        const label = c === HOT ? "HOT" : "COLD";
        add({ kind: "valve", side: "in", c, r: i, from: nodeS(c, i), to: nodeJin(i), ...branch, name: `${REACTORS[i]} IN_${label}` });
        add({ kind: "valve", side: "out", c, r: i, from: nodeJout(i), to: nodeR(c, i), ...branch, name: `${REACTORS[i]} OUT_${label}` });
      }
    }
    for (let i = 0; i < 3; i++) add({ kind: "jacket", r: i, from: nodeJin(i), to: nodeJout(i), ...jacket, name: `Chaqueta ${REACTORS[i]}` });

    const pumpIdx = [HOT, COLD].map((c) => elements.findIndex((e) => e.kind === "pump" && e.c === c));
    const outletIdx = [HOT, COLD].map((c) => elements.findIndex((e) => e.to === OUTLET(c)));
    return { p, elements, pumpIdx, outletIdx, leakF, leakR, q1, branch, jacket };
  }

  // ---------- Solución de un estado ----------
  // states[i]: 0 reposo, 1 enfría (pareja fría abierta), 2 calienta (pareja caliente abierta)
  // volumes: [V caliente, V fría] en L; fills[i]: fracción llena de cada chaqueta.
  function fixedHead(model, id, volumes) {
    const p = model.p;
    if (id === JACKET_SINK) return 0;
    const c = id === SUCTION(HOT) || id === OUTLET(HOT) ? HOT : COLD;
    const rise = (volumes[c] - p.bathInitialVolume) / 1000 / p.bathArea;
    return rise + (c === COLD ? p.coldBathHeight : 0);
  }

  function valveIsOpen(e, states) {
    return states[e.r] === (e.c === HOT ? 2 : 1);
  }

  function elementFlow(model, e, dh, states, fills) {
    const p = model.p;
    switch (e.kind) {
      case "pump": return resistFlow(e.H0 + dh, e.a, e.b);
      case "pipe": return resistFlow(dh, e.a, e.b);
      case "purge": return p.purgeOpen ? resistFlow(dh, e.a, e.b) : [EPS * dh, EPS];
      case "jacket": return resistFlow(dh, e.a, e.b);
      case "valve": {
        const check = e.side === "in" ? p.checkIn : p.checkOut;
        if (valveIsOpen(e, states)) {
          if (!check) return resistFlow(dh, e.a, e.b);
          // Antirretorno: abierto si Δh > 0, prácticamente cerrado si Δh < 0 (transición suave).
          const [q, dq] = resistFlow(dh, e.a, e.b);
          const th = Math.tanh(dh / SMOOTH), w = 0.5 * (1 + th), dw = (0.5 * (1 - th * th)) / SMOOTH;
          return [w * q + (1 - w) * EPS * dh, w * dq + dw * q + (1 - w) * EPS - dw * EPS * dh];
        }
        const gf = Math.max(model.leakF, EPS);
        const gr = Math.max(check ? 0 : model.leakR, EPS);
        return smoothLeak(dh, gf, gr);
      }
    }
    throw new Error("elemento desconocido " + e.kind);
  }

  // Durante el llenado, la chaqueta no conecta Jin con Jout: el agua de Jin se acumula.
  function effectiveEnds(e, fills) {
    if (e.kind === "jacket" && fills[e.r] < 1) return [e.from, JACKET_SINK];
    return [e.from, e.to];
  }

  function solveLinear(A, b, n) {
    for (let k = 0; k < n; k++) {
      let piv = k, best = Math.abs(A[k * n + k]);
      for (let r = k + 1; r < n; r++) { const v = Math.abs(A[r * n + k]); if (v > best) { best = v; piv = r; } }
      if (piv !== k) {
        for (let j = 0; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[piv * n + j]; A[piv * n + j] = t; }
        const t = b[k]; b[k] = b[piv]; b[piv] = t;
      }
      const d = A[k * n + k];
      for (let r = k + 1; r < n; r++) {
        const f = A[r * n + k] / d;
        if (f === 0) continue;
        for (let j = k; j < n; j++) A[r * n + j] -= f * A[k * n + j];
        b[r] -= f * b[k];
      }
    }
    const x = new Float64Array(n);
    for (let k = n - 1; k >= 0; k--) {
      let s = b[k];
      for (let j = k + 1; j < n; j++) s -= A[k * n + j] * x[j];
      x[k] = s / A[k * n + k];
    }
    return x;
  }

  // Punto de partida: la ida a la carga de su bomba, el retorno a la del baño, las cajas al medio.
  function initialGuess(model) {
    const h = new Float64Array(N_NODES);
    for (const c of [HOT, COLD]) {
      const H0 = c === HOT ? model.p.pumpHeadHot : model.p.pumpHeadCold;
      h[nodeP(c)] = H0;
      for (let i = 0; i < 3; i++) { h[nodeS(c, i)] = H0; h[nodeR(c, i)] = 0; }
    }
    const mid = (model.p.pumpHeadHot + model.p.pumpHeadCold) / 4;
    for (let i = 0; i < 3; i++) { h[nodeJin(i)] = mid; h[nodeJout(i)] = mid; }
    return h;
  }

  function solveState(model, states, volumes, fills, guess) {
    const n = N_NODES;
    const h = guess ? Float64Array.from(guess) : initialGuess(model);
    const flows = new Float64Array(model.elements.length);
    const fixed = new Map();
    const headOf = (x, id) => {
      if (id >= 0) return x[id];
      if (!fixed.has(id)) fixed.set(id, fixedHead(model, id, volumes));
      return fixed.get(id);
    };
    // Residuo (balance de caudal en cada nodo) y, si se pide, su jacobiano.
    const evaluate = (x, withJ) => {
      const F = new Float64Array(n), J = withJ ? new Float64Array(n * n) : null;
      for (const e of model.elements) {
        const [a, b] = effectiveEnds(e, fills);
        const [q, dq] = elementFlow(model, e, headOf(x, a) - headOf(x, b), states, fills);
        flows[e.id] = q;
        if (a >= 0) { F[a] -= q; if (J) { J[a * n + a] -= dq; if (b >= 0) J[a * n + b] += dq; } }
        if (b >= 0) { F[b] += q; if (J) { J[b * n + b] -= dq; if (a >= 0) J[b * n + a] += dq; } }
      }
      let norm = 0, merit = 0;
      for (let k = 0; k < n; k++) { norm = Math.max(norm, Math.abs(F[k])); merit += F[k] * F[k]; }
      return { F, J, norm, merit };
    };
    let iter = 0, cur = evaluate(h, true);
    for (; iter < 100 && cur.norm > 1e-11; iter++) {
      const dx = solveLinear(cur.J, cur.F.map((v) => -v), n);
      let maxStep = 0;
      for (let k = 0; k < n; k++) maxStep = Math.max(maxStep, Math.abs(dx[k]));
      let s = maxStep > 1 ? 1 / maxStep : 1;
      // Búsqueda en línea: acepta el paso solo si baja el residuo.
      let trial = null, xNew = null;
      for (let tries = 0; tries < 40; tries++, s /= 2) {
        xNew = h.map((v, k) => v + s * dx[k]);
        trial = evaluate(xNew, false);
        if (trial.merit < cur.merit) break;
      }
      h.set(xNew);
      cur = evaluate(h, true);
    }
    if (cur.norm > 1e-9 && guess) return solveState(model, states, volumes, fills, null);
    if (cur.norm > 1e-9) throw new Error(`Sin convergencia para estados ${states} (residuo ${cur.norm})`);
    return { h, flows, iter, resNorm: cur.norm };
  }

  // Caudales netos hacia cada baño (L/min): retorno − bomba.
  function bathRates(model, sol) {
    return [HOT, COLD].map((c) => sol.flows[model.outletIdx[c]] - sol.flows[model.pumpIdx[c]]);
  }
  function jacketInflow(model, sol, r) {
    const e = model.elements.find((x) => x.kind === "jacket" && x.r === r);
    return sol.flows[e.id];
  }

  // ---------- Simulación de un registro ----------
  function classify(states) {
    const nc = states.filter((s) => s === 1).length, nh = states.filter((s) => s === 2).length;
    return `${nc}f${nh}c`;
  }

  function simulate(model, dataset, opts) {
    opts = Object.assign({ gridPoints: 2400, maxStep: 600, jacketsFull: true }, opts || {});
    const p = model.p;
    const T = dataset.duration;
    const ev = dataset.events;
    const states = [0, 0, 0];
    const volumes = [p.bathInitialVolume, p.bathInitialVolume];
    const fills = opts.jacketsFull ? [1, 1, 1] : [0, 0, 0];
    const overflow = [0, 0];
    let dryAt = null, overflowAt = null;
    const nG = opts.gridPoints;
    const grid = { t: new Float64Array(nG + 1), vh: new Float64Array(nG + 1), vc: new Float64Array(nG + 1), net: new Float64Array(nG + 1) };
    for (let g = 0; g <= nG; g++) grid.t[g] = (T * g) / nG;
    let gi = 0;
    let cumNet = 0; // L acumulados que entran al baño frío desde el circuito (≈ traspaso caliente → frío)
    const byClass = {};
    const leakVol = new Float64Array(model.elements.length * 2); // [directo, inverso] por elemento
    // Caché: con las chaquetas llenas, la solución depende solo del estado de las válvulas y de
    // los niveles de los baños. Redondear el volumen a VOL_STEP cambia la carga en < 1 mm.
    const VOL_STEP = 0.05;
    const cache = new Map();
    const valveIds = model.elements.filter((e) => e.kind === "valve").map((e) => e.id);
    let guess = null, ei = 0, t = 0, solves = 0;
    while (t < T) {
      while (ei < ev.length && ev[ei][0] <= t) {
        if (states[ev[ei][1]] !== ev[ei][2]) guess = null; // otro estado: partir de la estimación física
        states[ev[ei][1]] = ev[ei][2]; ei++;
      }
      let tNext = Math.min(T, ei < ev.length ? ev[ei][0] : T, t + opts.maxStep);
      const filling = fills.some((f) => f < 1);
      if (filling && fills.some((f, i) => f < 1 && states[i] !== 0)) tNext = Math.min(tNext, t + 1);
      if (tNext <= t) tNext = t + 1;
      let sol;
      const key = filling ? null
        : `${states[0]}${states[1]}${states[2]}|${Math.round(volumes[HOT] / VOL_STEP)}|${Math.round(volumes[COLD] / VOL_STEP)}`;
      if (key && cache.has(key)) sol = cache.get(key);
      else {
        const vq = key ? volumes.map((v) => Math.round(v / VOL_STEP) * VOL_STEP) : volumes;
        sol = solveState(model, states, vq, fills, guess);
        guess = sol.h; solves++;
        sol = { h: sol.h, flows: Float64Array.from(sol.flows) };
        if (key) cache.set(key, sol);
      }
      const rates = bathRates(model, sol);
      const dt = tNext - t;
      // Registro en la grilla (los volúmenes son lineales dentro del intervalo).
      while (gi <= nG && grid.t[gi] <= tNext) {
        const tau = (grid.t[gi] - t) / 60;
        grid.vh[gi] = volumes[HOT] + rates[HOT] * tau;
        grid.vc[gi] = volumes[COLD] + rates[COLD] * tau;
        grid.net[gi] = cumNet + rates[COLD] * tau;
        gi++;
      }
      const ck = classify(states);
      const cls = byClass[ck] || (byClass[ck] = { time: 0, toCold: 0 });
      cls.time += dt; cls.toCold += (rates[COLD] * dt) / 60;
      cumNet += (rates[COLD] * dt) / 60;
      for (const id of valveIds) {
        const e = model.elements[id];
        if (valveIsOpen(e, states)) continue;
        const q = sol.flows[id];
        leakVol[id * 2 + (q >= 0 ? 0 : 1)] += (Math.abs(q) * dt) / 60;
      }
      for (let i = 0; i < 3; i++) {
        if (fills[i] < 1) fills[i] = Math.min(1, fills[i] + (jacketInflow(model, sol, i) * dt) / 60 / p.jacketVolume);
      }
      for (const c of [HOT, COLD]) {
        volumes[c] += (rates[c] * dt) / 60;
        if (volumes[c] > p.bathRimVolume) {
          overflow[c] += volumes[c] - p.bathRimVolume; volumes[c] = p.bathRimVolume;
          if (overflowAt === null) overflowAt = { t: tNext, c };
        }
        if (volumes[c] < 0) { volumes[c] = 0; if (dryAt === null) dryAt = { t: tNext, c }; }
      }
      t = tNext;
    }
    while (gi <= nG) { grid.vh[gi] = volumes[HOT]; grid.vc[gi] = volumes[COLD]; grid.net[gi] = cumNet; gi++; }
    const leaks = model.elements.filter((e) => e.kind === "valve").map((e) => ({
      name: e.name, c: e.c, side: e.side, forward: leakVol[e.id * 2], reverse: leakVol[e.id * 2 + 1],
    }));
    return { grid, cumNet, byClass, leaks, overflow, overflowAt, dryAt, solves, duration: T };
  }

  // Estado de las válvulas en el instante t (búsqueda binaria en los eventos).
  function statesAt(dataset, t) {
    const ev = dataset.events;
    let lo = 0, hi = ev.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ev[mid][0] <= t) lo = mid + 1; else hi = mid; }
    const s = [0, 0, 0], last = [0, 0, 0], lastIdx = [-1, -1, -1];
    // Recorre hacia atrás hasta conocer el último evento de cada fermentador.
    for (let k = lo - 1, found = 0; k >= 0 && found < 3; k--) {
      const r = ev[k][1];
      if (lastIdx[r] < 0) { lastIdx[r] = k; s[r] = ev[k][2]; last[r] = ev[k][0]; found++; }
    }
    return { states: s, since: last, lastIdx, index: lo };
  }

  // Último circuito (1 frío, 2 caliente) que pasó por la chaqueta r antes del evento beforeIdx.
  function previousActive(dataset, r, beforeIdx) {
    const ev = dataset.events;
    for (let k = beforeIdx - 1; k >= 0; k--) {
      if (ev[k][1] === r && ev[k][2] !== 0) return ev[k][2];
    }
    return 0;
  }

  // Llenado de una chaqueta vacía con un circuito abierto (para la demostración).
  function simulateFill(model, r, circuit, seconds) {
    const states = [0, 0, 0]; states[r] = circuit === HOT ? 2 : 1;
    const fills = [1, 1, 1]; fills[r] = 0;
    const volumes = [model.p.bathInitialVolume, model.p.bathInitialVolume];
    const out = [];
    let guess = null;
    for (let t = 0; t <= seconds; t += 0.5) {
      const sol = solveState(model, states, volumes, fills, guess); guess = sol.h;
      const q = fills[r] < 1 ? jacketInflow(model, sol, r) : sol.flows[model.elements.find((e) => e.kind === "jacket" && e.r === r).id];
      out.push({ t, fill: fills[r], q });
      if (fills[r] < 1) fills[r] = Math.min(1, fills[r] + (q * 0.5) / 60 / model.p.jacketVolume);
    }
    return out;
  }

  return {
    HOT, COLD, REACTORS, CIRCUIT_NAMES, DEFAULTS, N_NODES,
    nodeP, nodeS, nodeR, nodeJin, nodeJout,
    buildModel, solveState, bathRates, simulate, statesAt, previousActive, simulateFill, valveIsOpen, classify,
  };
});
