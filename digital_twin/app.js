/* Interfaz del gemelo digital hidráulico: diagrama animado, reproducción del registro,
 * gráficos, tablas de análisis y parámetros. El modelo está en model.js. */
(function () {
  "use strict";
  const M = window.HydroModel;
  const DATA = window.VALVE_DATASETS;
  const { HOT, COLD } = M;
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toLocaleString("es-CL", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
  const fmtSigned = (x, d = 1) => {
    const r = Number(x.toFixed(d)) || 0; // evita «-0,0»
    return (r > 0 ? "+" : "") + fmt(r, d);
  };

  // ---------- Geometría del diagrama (viewBox 1000 x 600) ----------
  const CX = [200, 390, 580];
  const Y = { hr: 60, hs: 95, cr: 150, cs: 185 };
  const ELBOW = 40;
  const RISER = { hs: 890, hr: 970, cs: 750, cr: 830 };
  const BATH = { top: 380, depth: 180, w: 130, x: [865, 725] }; // [caliente, frío]
  const PUMP_Y = 530, RETURN_END = 400;
  const ih = (r) => CX[r] - 39, oh = (r) => CX[r] + 39, ic = (r) => CX[r] - 84, oc = (r) => CX[r] + 84;
  const lineY = (c, side) => (c === HOT ? (side === "supply" ? Y.hs : Y.hr) : side === "supply" ? Y.cs : Y.cr);
  const tapX = (c, side, r) => (c === HOT ? (side === "supply" ? ih(r) : oh(r)) : side === "supply" ? ic(r) : oc(r));
  const riserX = (c, side) => (c === HOT ? (side === "supply" ? RISER.hs : RISER.hr) : side === "supply" ? RISER.cs : RISER.cr);

  function pathFor(e) {
    const c = e.c;
    switch (e.kind) {
      case "pipe": {
        const side = e.seg, y = lineY(c, side);
        if (side === "supply") {
          if (e.i === 3) return `M${riserX(c, side)} ${PUMP_Y - 10} V${y} H${tapX(c, side, 2)}`;
          return `M${tapX(c, side, e.i)} ${y} H${tapX(c, side, e.i - 1)}`;
        }
        if (e.i === 3) return `M${tapX(c, side, 2)} ${y} H${riserX(c, side)} V${RETURN_END}`;
        return `M${tapX(c, side, e.i - 1)} ${y} H${tapX(c, side, e.i)}`;
      }
      case "purge":
        return `M${tapX(c, "supply", 0)} ${lineY(c, "supply")} H${ELBOW} V${lineY(c, "return")} H${tapX(c, "return", 0)}`;
      case "valve": {
        const r = e.r, cx = CX[r];
        if (e.side === "in") return c === HOT ? `M${ih(r)} ${Y.hs} V285` : `M${ic(r)} ${Y.cs} V310 H${cx - 39} V285`;
        return c === HOT ? `M${cx + 39} 285 V${Y.hr}` : `M${cx + 39} 285 V310 H${oc(r)} V${Y.cr}`;
      }
      case "jacket": {
        const cx = CX[e.r];
        return `M${cx - 39} 285 H${cx - 8} V365 H${cx - 86} V535 H${cx - 64} M${cx + 64} 410 H${cx + 86} V365 H${cx + 8} V285 H${cx + 39}`;
      }
    }
    return null;
  }
  // Área de paso para convertir caudal en velocidad visible (px/s a escala ≈ 300 px/m).
  const AREA = { pipe: (Math.PI / 4) * 0.0144 ** 2, purge: (Math.PI / 4) * 0.0144 ** 2, valve: (Math.PI / 4) * 0.01 ** 2, jacket: (Math.PI / 4) * 0.008 ** 2 };
  const PX_PER_M = 300;

  // ---------- Estado de la app ----------
  const PARAMS = [
    { key: "pumpHeadHot", label: "Bomba caliente: presión a caudal cero", unit: "m", min: 0.5, max: 6, step: 0.1, d: 1, tag: "supuesto" },
    { key: "pumpHeadCold", label: "Bomba fría: presión a caudal cero", unit: "m", min: 0.5, max: 6, step: 0.1, d: 1, tag: "supuesto" },
    { key: "pumpMaxFlow", label: "Bombas: caudal máximo", unit: "L/min", min: 4, max: 30, step: 1, d: 0, tag: "supuesto" },
    { key: "jacketVolume", label: "Volumen de la chaqueta", unit: "L", min: 0.2, max: 1.5, step: 0.05, d: 2, tag: "supuesto" },
    { key: "fillTime", label: "Llenado de una chaqueta vacía", unit: "s", min: 10, max: 90, step: 1, d: 0, tag: "medido" },
    { key: "leakForward", label: "Fuga de un solenoide cerrado", unit: "mL/h por m", scale: 1000, min: 0, max: 500, step: 5, d: 0, tag: "supuesto" },
    { key: "leakReverseFactor", label: "Fuga en sentido contrario", unit: "× la directa", min: 0, max: 20, step: 0.5, d: 1, tag: "supuesto" },
    { key: "coldBathHeight", label: "Altura del baño frío sobre el caliente", unit: "cm", scale: 100, min: -30, max: 30, step: 1, d: 0, tag: "desconocido" },
    { key: "bathInitialVolume", label: "Volumen inicial de cada baño", unit: "L", min: 5, max: 12.5, step: 0.1, d: 1, tag: "equipo de 10 L" },
  ];
  const TOGGLES = [
    { key: "purgeOpen", label: "Purga abierta durante la fermentación" },
    { key: "checkIn", label: "Antirretorno en las ramas IN" },
    { key: "checkOut", label: "Antirretorno en las ramas OUT" },
  ];
  const S = {
    params: {}, model: null, dsKey: "lab022_024", ds: null, sim: null,
    t: 0, playing: false, speed: 60, demo: null,
    solCache: new Map(), view: null, lastChart: 0, dirtyCharts: true, valveCols: null,
  };

  // ---------- Construcción del SVG ----------
  const svg = $("plant");
  const el = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  };
  const layers = {};
  const refs = { base: {}, flow: {}, hit: {}, sol: {}, solRing: {}, jacketOld: [], jacketNew: [], jacketTxt: [], bathWater: [], bathTxt: [], bathWarn: [], purge: [] };

  function buildSvg() {
    const defs = el("defs", {}, svg);
    for (let r = 0; r < 3; r++) {
      const cp = el("clipPath", { id: `jk${r}` }, defs);
      el("rect", { x: CX[r] - 64, y: 390, width: 128, height: 165, rx: 12 }, cp);
    }
    const mk = el("marker", { id: "arrowhead", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" }, defs);
    el("path", { d: "M2 1L8 5L2 9", fill: "none", stroke: "context-stroke", "stroke-width": 1.6 }, mk);
    for (const name of ["baths", "base", "flow", "boxes", "reactors", "labels", "hit"]) layers[name] = el("g", { class: name }, svg);

    // Baños
    for (const c of [HOT, COLD]) {
      const x = BATH.x[c], col = c === HOT ? "var(--hot)" : "var(--cold)";
      refs.bathWater[c] = el("rect", { x: x + 1, width: BATH.w - 2, fill: col, "fill-opacity": 0.28 }, layers.baths);
      el("rect", { x, y: BATH.top, width: BATH.w, height: BATH.depth, rx: 6, fill: "none", stroke: "var(--pipe-gray)", "stroke-width": 1.5 }, layers.baths);
      el("text", { x: x + BATH.w / 2, y: BATH.top - 10, "text-anchor": "middle", "font-size": 14, "font-weight": 600, fill: "var(--text)" }, layers.labels).textContent = c === HOT ? "Baño caliente" : "Baño frío";
      refs.bathTxt[c] = el("text", { x: x + BATH.w / 2, "text-anchor": "middle", "font-size": 13, "font-weight": 600, fill: "var(--text)" }, layers.labels);
      refs.bathWarn[c] = el("text", { x: x + BATH.w / 2, y: BATH.top + 18, "text-anchor": "middle", "font-size": 12, "font-weight": 600, fill: "var(--hot)" }, layers.labels);
      const px = riserX(c, "supply");
      el("circle", { cx: px, cy: PUMP_Y, r: 10, fill: "var(--surface)", stroke: col, "stroke-width": 2 }, layers.boxes);
      el("path", { d: `M${px - 4} ${PUMP_Y + 4} L${px} ${PUMP_Y - 5} L${px + 4} ${PUMP_Y + 4} Z`, fill: col }, layers.boxes);
      el("text", { x: px, y: PUMP_Y + 26, "text-anchor": "middle", "font-size": 11, fill: "var(--muted)" }, layers.labels).textContent = "bomba";
    }
    // Elementos con caudal
    for (const e of S.model.elements) {
      const d = pathFor(e);
      if (!d) continue;
      const isPvc = e.kind === "pipe" || e.kind === "purge";
      const color = e.kind === "jacket" ? "var(--pipe-gray)" : e.c === HOT ? "var(--hot)" : "var(--cold)";
      const w = isPvc ? 7 : e.kind === "valve" ? 3.5 : 3;
      refs.base[e.id] = el("path", { d, fill: "none", stroke: color, "stroke-width": w, "stroke-linejoin": "round", "stroke-linecap": "round" }, layers.base);
      refs.flow[e.id] = el("path", { d, fill: "none", stroke: "var(--dash)", "stroke-width": Math.max(1.2, w - 3.2), "stroke-dasharray": isPvc ? "7 11" : "4 8", "stroke-linecap": "round", opacity: 0 }, layers.flow);
      const hit = el("path", { d, fill: "none", stroke: "transparent", "stroke-width": 14, "data-id": e.id, style: "pointer-events:stroke;cursor:help" }, layers.hit);
      refs.hit[e.id] = hit;
    }
    // Purga
    for (const c of [HOT, COLD]) {
      const y = lineY(c, "supply");
      refs.purge[c] = el("path", { d: `M55 ${y - 7} L69 ${y + 7} L69 ${y - 7} L55 ${y + 7} Z`, "stroke-width": 1.5, stroke: "var(--valve)" }, layers.boxes);
      el("text", { x: 62, y: y + 22, "text-anchor": "middle", "font-size": 11, fill: "var(--text-2)" }, layers.labels).textContent = "purga";
    }
    // Nombres de las líneas
    const lineLabels = [[Y.hr, "retorno caliente"], [Y.hs, "ida caliente"], [Y.cr, "retorno frío"], [Y.cs, "ida fría"]];
    for (const [y, t] of lineLabels) el("text", { x: 700, y: y - 9, "text-anchor": "middle", "font-size": 11, fill: "var(--text-2)" }, layers.labels).textContent = t;

    // Cajas, válvulas manuales, solenoides y chaquetas
    for (let r = 0; r < 3; r++) {
      const cx = CX[r];
      el("rect", { x: cx - 72, y: 235, width: 144, height: 110, rx: 8, fill: "none", stroke: "var(--muted)", "stroke-dasharray": "5 4" }, layers.boxes);
      // Válvulas manuales (siempre abiertas en operación)
      for (const [x, y] of [[ih(r), 122], [oh(r), 78], [ic(r), 215], [oc(r), 215]]) {
        el("path", { d: `M${x - 6} ${y - 7} L${x + 6} ${y - 7} L${x - 6} ${y + 7} L${x + 6} ${y + 7} Z`, fill: "var(--valve)" }, layers.boxes);
      }
      // T en las líneas y en la caja
      for (const [x, y] of [[ih(r), Y.hs], [oh(r), Y.hr], [ic(r), Y.cs], [oc(r), Y.cr], [cx - 39, 285], [cx + 39, 285]]) {
        el("circle", { cx: x, cy: y, r: 3.5, fill: "var(--valve)" }, layers.boxes);
      }
      // Solenoides
      for (const e of S.model.elements.filter((x) => x.kind === "valve" && x.r === r)) {
        const x = e.side === "in" ? cx - 62 : cx + 16, y = e.c === HOT ? 247 : 297;
        const g = el("g", { "data-id": e.id, style: "cursor:help" }, layers.boxes);
        refs.solRing[e.id] = el("rect", { x: x - 4, y: y - 4, width: 54, height: 34, rx: 7, fill: "none", stroke: "var(--leak)", "stroke-width": 2.5, opacity: 0, class: "pulse" }, g);
        refs.sol[e.id] = el("rect", { x, y, width: 46, height: 26, rx: 5, "stroke-width": 1.5, stroke: e.c === HOT ? "var(--hot)" : "var(--cold)" }, g);
        const tx = el("text", { x: x + 23, y: y + 17.5, "text-anchor": "middle", "font-size": 12, "font-weight": 600 }, g);
        tx.textContent = e.side === "in" ? "IN" : "OUT";
        refs.sol[e.id].txt = tx;
      }
      // Chaqueta
      const jg = el("g", { "clip-path": `url(#jk${r})` }, layers.reactors);
      refs.jacketOld[r] = el("rect", { x: cx - 64, y: 390, width: 128, height: 165 }, jg);
      refs.jacketNew[r] = el("rect", { x: cx - 64, width: 128 }, jg);
      el("rect", { x: cx - 64, y: 390, width: 128, height: 165, rx: 12, fill: "none", stroke: "var(--pipe-gray)", "stroke-width": 1.5 }, layers.reactors);
      el("rect", { x: cx - 48, y: 402, width: 96, height: 141, rx: 8, fill: "var(--surface)", stroke: "var(--pipe-gray)" }, layers.reactors);
      el("text", { x: cx, y: 462, "text-anchor": "middle", "font-size": 18, "font-weight": 600, fill: "var(--text)" }, layers.reactors).textContent = M.REACTORS[r];
      el("text", { x: cx, y: 482, "text-anchor": "middle", "font-size": 11, fill: "var(--muted)" }, layers.reactors).textContent = "mosto 2 L";
      refs.jacketTxt[r] = el("text", { x: cx, y: 578, "text-anchor": "middle", "font-size": 12, fill: "var(--text-2)" }, layers.labels);
      el("text", { x: cx - 66, y: 552, "text-anchor": "end", "font-size": 10, fill: "var(--muted)" }, layers.labels).textContent = "entra";
      el("text", { x: cx + 66, y: 404, "text-anchor": "start", "font-size": 10, fill: "var(--muted)" }, layers.labels).textContent = "sale";
    }
    // Interacción: tooltip por elemento
    svg.addEventListener("mousemove", (ev) => {
      const tgt = ev.target.closest("[data-id]");
      const tip = $("tooltip");
      if (!tgt || !S.view) { tip.hidden = true; return; }
      const e = S.model.elements[+tgt.getAttribute("data-id")];
      tip.innerHTML = describeElement(e);
      const box = svg.parentElement.getBoundingClientRect();
      tip.style.left = `${ev.clientX - box.left + 14}px`;
      tip.style.top = `${ev.clientY - box.top + 14}px`;
      tip.hidden = false;
    });
    svg.addEventListener("mouseleave", () => ($("tooltip").hidden = true));
  }

  function describeElement(e) {
    const v = S.view, q = v.sol.flows[e.id];
    let html = `<b>${e.name}</b><br>`;
    if (e.kind === "valve") {
      const open = M.valveIsOpen(e, v.states);
      html += open ? "Abierto" : "Cerrado";
      html += `<br>Caudal: ${open ? fmt(q, 2) + " L/min" : fmtSigned(q * 60000, 1) + " mL/h"}`;
      if (!open && Math.abs(q * 60000) > 0.05) {
        const fwd = q > 0;
        html += `<br>${e.side === "in" ? (fwd ? "de la línea hacia la caja" : "de la caja hacia la línea") : fwd ? "de la caja hacia el retorno" : "del retorno hacia la caja"}`;
      }
    } else {
      html += `Caudal: ${Math.abs(q) < 1e-3 ? fmtSigned(q * 60000, 1) + " mL/h" : fmt(q, 2) + " L/min"}`;
    }
    return html;
  }

  // ---------- Modelo y simulación ----------
  function rebuild() {
    $("param-error").textContent = "";
    let model;
    try { model = M.buildModel(S.params); } catch (err) { $("param-error").textContent = err.message; return; }
    const firstBuild = !S.model;
    S.model = model;
    S.solCache.clear();
    if (firstBuild) buildSvg();
    S.sim = M.simulate(model, S.ds);
    S.dirtyCharts = true;
    S.view = null;
    renderAnalysis();
    setTimeout(renderScenarios, 0);
  }

  function solveCached(states, volumes, fills) {
    const filling = fills.some((f) => f < 1);
    const key = filling ? null : `${states.join("")}|${Math.round(volumes[0] / 0.05)}|${Math.round(volumes[1] / 0.05)}`;
    if (key && S.solCache.has(key)) return S.solCache.get(key);
    const sol = M.solveState(S.model, states, volumes, fills);
    const out = { h: sol.h, flows: Float64Array.from(sol.flows) };
    if (key) { if (S.solCache.size > 5000) S.solCache.clear(); S.solCache.set(key, out); }
    return out;
  }

  function gridAt(arr, t) {
    const g = S.sim.grid, n = g.t.length - 1, x = (t / S.sim.duration) * n;
    const i = Math.max(0, Math.min(n - 1, Math.floor(x))), f = x - i;
    return arr[i] * (1 - f) + arr[i + 1] * f;
  }

  function computeView(now) {
    const ds = S.ds, model = S.model;
    let states, fills = [1, 1, 1], jacket = [];
    const volumes = [gridAt(S.sim.grid.vh, S.t), gridAt(S.sim.grid.vc, S.t)];
    if (S.demo) {
      const el = (now - S.demo.start) / 1000;
      const k = Math.min(S.demo.series.length - 1, Math.floor(el / 0.5));
      const phi = S.demo.series[k].fill;
      states = [1, 0, 0];
      fills = [phi, 1, 1];
      jacket = [{ oldC: 0, newC: 1, phi }, { oldC: 0, newC: 0, phi: 1 }, { oldC: 0, newC: 0, phi: 1 }];
      if (el > S.demo.series[S.demo.series.length - 1].t + 3) S.demo = null;
      const sol = M.solveState(model, states, volumes, fills);
      return { states, volumes, sol, jacket, demo: { el, phi } };
    }
    const at = M.statesAt(ds, S.t);
    states = at.states;
    const sol = solveCached(states, volumes, fills);
    for (let r = 0; r < 3; r++) {
      const prev = at.lastIdx[r] >= 0 ? M.previousActive(ds, r, at.lastIdx[r]) : 0;
      if (states[r] === 0) jacket.push({ oldC: prev, newC: prev, phi: 1 });
      else {
        const q = sol.flows[model.elements.find((e) => e.kind === "jacket" && e.r === r).id];
        const phi = Math.min(1, (q * (S.t - at.since[r])) / 60 / model.p.jacketVolume);
        jacket.push({ oldC: prev, newC: states[r], phi });
      }
    }
    return { states, volumes, sol, jacket };
  }

  // ---------- Dibujo del diagrama ----------
  const waterColor = (s) => (s === 2 ? "var(--hot-soft)" : s === 1 ? "var(--cold-soft)" : "var(--surface)");
  function renderPlant(dtReal) {
    const v = S.view, model = S.model;
    for (const e of model.elements) {
      const f = refs.flow[e.id];
      if (!f) continue;
      const q = v.sol.flows[e.id];
      const speed = Math.min(400, (Math.abs(q) / 60000 / (AREA[e.kind] || AREA.pipe)) * PX_PER_M);
      if (speed < 0.5) { f.setAttribute("opacity", 0); continue; }
      f.setAttribute("opacity", 1);
      const off = (f._off || 0) - Math.sign(q) * speed * dtReal;
      f._off = off % 1000;
      f.setAttribute("stroke-dashoffset", f._off);
    }
    for (const [id, rect] of Object.entries(refs.sol)) {
      const e = model.elements[id];
      const open = M.valveIsOpen(e, v.states);
      rect.setAttribute("fill", open ? (e.c === HOT ? "var(--hot)" : "var(--cold)") : "var(--surface)");
      rect.txt.setAttribute("fill", open ? "#ffffff" : "var(--text-2)");
      const leak = !open && Math.abs(v.sol.flows[id] * 60000) > 1;
      refs.solRing[id].setAttribute("opacity", leak ? 1 : 0);
    }
    for (const c of [HOT, COLD]) {
      const open = model.p.purgeOpen;
      refs.purge[c].setAttribute("fill", open ? "var(--surface)" : "var(--valve)");
      const vol = v.volumes[c];
      const level = Math.min(BATH.depth, vol / model.p.bathArea); // mm = px
      refs.bathWater[c].setAttribute("y", BATH.top + BATH.depth - level);
      refs.bathWater[c].setAttribute("height", Math.max(0, level - 1));
      refs.bathTxt[c].setAttribute("y", Math.min(BATH.top + BATH.depth - 8, BATH.top + BATH.depth - level + 22));
      refs.bathTxt[c].textContent = `${fmt(vol, 2)} L`;
      refs.bathWarn[c].textContent = vol >= model.p.bathRimVolume - 1e-6 ? "rebalsando" : vol <= 0 ? "vacío" : "";
    }
    for (let r = 0; r < 3; r++) {
      const j = v.jacket[r];
      refs.jacketOld[r].setAttribute("fill", waterColor(j.oldC));
      const hNew = 165 * j.phi;
      refs.jacketNew[r].setAttribute("y", 555 - hNew);
      refs.jacketNew[r].setAttribute("height", hNew);
      refs.jacketNew[r].setAttribute("fill", waterColor(j.newC));
      const s = v.states[r];
      const q = v.sol.flows[model.elements.find((e) => e.kind === "jacket" && e.r === r).id];
      let txt = s === 1 ? `enfría · ${fmt(q, 2)} L/min` : s === 2 ? `calienta · ${fmt(q, 2)} L/min` : "reposo";
      if (v.demo && r === 0) txt = `llenando · ${fmt(v.demo.el, 0)} s · ${fmt(100 * v.demo.phi, 0)} %`;
      refs.jacketTxt[r].textContent = txt;
    }
  }

  // ---------- Panel lateral ----------
  const STATE_NAMES = ["reposo", "enfría", "calienta"];
  function renderSide() {
    const v = S.view, model = S.model;
    const rates = M.bathRates(model, v.sol);
    const mlh = rates[COLD] * 60000;
    // Durante la demostración el baño frío pierde el agua que queda en la chaqueta: no es traspaso.
    $("now-rate").textContent = v.demo ? "— (llenando la chaqueta)" : `${fmtSigned(mlh, 1)} mL/h`;
    $("now-cum").textContent = `${fmtSigned(gridAt(S.sim.grid.net, S.t), 2)} L`;
    $("now-reactors").innerHTML = "<tr><th>Fermentador</th><th>Estado</th><th class='num'>Chaqueta</th></tr>" + [0, 1, 2].map((r) => {
      const q = v.sol.flows[model.elements.find((e) => e.kind === "jacket" && e.r === r).id];
      const s = v.states[r];
      return `<tr><td>${M.REACTORS[r]}</td><td><span class="badge s${s}">${STATE_NAMES[s]}</span></td><td class="num">${s ? fmt(q, 2) + " L/min" : "—"}</td></tr>`;
    }).join("");
    const head = (c) => v.sol.h[M.nodeS(c, 0)];
    $("now-baths").innerHTML = "<tr><th></th><th class='num'>Volumen</th><th class='num'>Al borde</th><th class='num'>Presión en la ida</th></tr>" + [HOT, COLD].map((c) => {
      const vol = v.volumes[c];
      return `<tr><td>${c === HOT ? "Caliente" : "Frío"}</td><td class="num">${fmt(vol, 2)} L</td><td class="num">${fmt(model.p.bathRimVolume - vol, 2)} L</td><td class="num">${fmt(head(c), 2)} m</td></tr>`;
    }).join("");
    const leaks = model.elements.filter((e) => e.kind === "valve" && !M.valveIsOpen(e, v.states))
      .map((e) => ({ e, q: v.sol.flows[e.id] * 60000 }))
      .sort((a, b) => Math.abs(b.q) - Math.abs(a.q)).slice(0, 5);
    $("now-leaks").innerHTML = "<tr><th>Solenoide cerrado</th><th class='num'>mL/h</th><th>Sentido</th></tr>" + leaks.map(({ e, q }) => {
      const dir = Math.abs(q) < 0.05 ? "—" : e.side === "in" ? (q > 0 ? "línea → caja" : "caja → línea") : q > 0 ? "caja → retorno" : "retorno → caja";
      return `<tr><td>${e.name}</td><td class="num">${fmt(Math.abs(q), 1)}</td><td>${dir}</td></tr>`;
    }).join("");
  }

  // ---------- Reloj ----------
  const t0ms = () => parseLocal(S.ds.t0);
  function parseLocal(s) { const [d, h] = s.split("T"); const [Y_, M_, D_] = d.split("-").map(Number); const [hh, mm, ss] = h.split(":").map(Number); return new Date(Y_, M_ - 1, D_, hh, mm, ss).getTime(); }
  const pad = (n) => String(n).padStart(2, "0");
  function dateLabel(t, withTime = true) {
    const d = new Date(t0ms() + t * 1000);
    const base = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
    return withTime ? `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}` : base;
  }
  function renderClock() {
    $("clock-date").textContent = dateLabel(S.t);
    let rel = `día ${fmt(S.t / 86400, 2)} del registro`;
    const ino = (S.ds.marks || []).find((m) => m[1] === "Inoculación");
    if (ino) rel += ` · ${fmtSigned((S.t - ino[0]) / 3600, 1)} h desde la inoculación`;
    $("clock-rel").textContent = rel;
    $("seek").value = Math.round(S.t);
  }

  // ---------- Gráficos ----------
  function setupCanvas(cv) {
    const dpr = window.devicePixelRatio || 1;
    if (!cv.dataset.h) cv.dataset.h = cv.getAttribute("height"); // alto en px CSS, antes de escalar
    const w = cv.clientWidth, h = +cv.dataset.h;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + "px"; }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const MARGIN = { l: 48, r: 96, t: 12, b: 24 };

  function timeTicks(T) {
    const days = T / 86400, step = days <= 20 ? 2 : days <= 60 ? 7 : 14;
    const ticks = [];
    for (let d = 0; d <= days + 1e-9; d += step) ticks.push(d * 86400);
    return ticks;
  }

  function drawVolChart() {
    const { ctx, w, h } = setupCanvas($("chart-vol"));
    const g = S.sim.grid, T = S.sim.duration, p = S.model.p;
    ctx.clearRect(0, 0, w, h);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < g.t.length; i++) { lo = Math.min(lo, g.vh[i], g.vc[i]); hi = Math.max(hi, g.vh[i], g.vc[i]); }
    lo = Math.min(lo, p.bathInitialVolume - 0.5); hi = Math.max(hi, p.bathRimVolume + 0.3);
    lo = Math.floor(lo); hi = Math.ceil(hi);
    const X = (t) => MARGIN.l + (t / T) * (w - MARGIN.l - MARGIN.r);
    const Yv = (v) => MARGIN.t + (1 - (v - lo) / (hi - lo)) * (h - MARGIN.t - MARGIN.b);
    ctx.font = "11px system-ui, sans-serif";
    ctx.strokeStyle = css("--line"); ctx.fillStyle = css("--muted"); ctx.lineWidth = 1;
    const ystep = hi - lo > 8 ? 2 : 1;
    for (let v = lo; v <= hi; v += ystep) {
      ctx.beginPath(); ctx.moveTo(MARGIN.l, Yv(v)); ctx.lineTo(w - MARGIN.r, Yv(v)); ctx.stroke();
      ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillText(`${v} L`, MARGIN.l - 6, Yv(v));
    }
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const t of timeTicks(T)) ctx.fillText(dateLabel(t, false).slice(0, 5), X(t), h - MARGIN.b + 6);
    for (const [t, label] of S.ds.marks || []) {
      ctx.setLineDash([4, 4]); ctx.strokeStyle = css("--muted");
      ctx.beginPath(); ctx.moveTo(X(t), MARGIN.t); ctx.lineTo(X(t), h - MARGIN.b); ctx.stroke(); ctx.setLineDash([]);
      ctx.textAlign = "left"; ctx.fillText(label, X(t) + 4, MARGIN.t);
    }
    ctx.setLineDash([6, 4]); ctx.strokeStyle = css("--text-2");
    ctx.beginPath(); ctx.moveTo(MARGIN.l, Yv(p.bathRimVolume)); ctx.lineTo(w - MARGIN.r, Yv(p.bathRimVolume)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = css("--text-2"); ctx.textAlign = "left"; ctx.textBaseline = "bottom";
    ctx.fillText(`borde ${fmt(p.bathRimVolume, 1)} L`, MARGIN.l + 4, Yv(p.bathRimVolume) - 2);
    const series = [[g.vh, css("--hot"), "caliente"], [g.vc, css("--cold"), "frío"]];
    for (const [arr, color] of series) {
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath();
      for (let i = 0; i < g.t.length; i++) { const x = X(g.t[i]), y = Yv(arr[i]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
    }
    // Etiquetas directas al final, separadas si chocan.
    const last = g.t.length - 1;
    let yh = Yv(g.vh[last]), yc = Yv(g.vc[last]);
    if (Math.abs(yh - yc) < 14) { const mid = (yh + yc) / 2, s = yh <= yc ? -1 : 1; yh = mid + 7 * s; yc = mid - 7 * s; }
    ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.font = "12px system-ui, sans-serif";
    for (const [y, arr, label, color] of [[yh, g.vh, "caliente", css("--hot")], [yc, g.vc, "frío", css("--cold")]]) {
      ctx.fillStyle = color; ctx.fillRect(w - MARGIN.r + 6, y - 1.5, 10, 3);
      ctx.fillStyle = css("--text"); ctx.fillText(`${label} ${fmt(arr[last], 2)} L`, w - MARGIN.r + 20, y);
    }
    // Cursor del instante actual
    const xc = X(S.t);
    ctx.strokeStyle = css("--text"); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xc, MARGIN.t); ctx.lineTo(xc, h - MARGIN.b); ctx.stroke();
    for (const [arr, color] of series) {
      ctx.fillStyle = color; ctx.strokeStyle = css("--surface"); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(xc, Yv(gridAt(arr, S.t)), 4.5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
    S.volChart = { X, w, h };
  }

  function computeValveCols(width) {
    const ds = S.ds, T = ds.duration, n = Math.max(1, Math.floor(width));
    const cols = [0, 1, 2].map(() => ({ cold: new Float64Array(n), hot: new Float64Array(n) }));
    const binW = T / n;
    const lastT = [0, 0, 0], lastS = [0, 0, 0];
    const add = (r, s, a, b) => {
      if (s === 0 || b <= a) return;
      const arr = s === 1 ? cols[r].cold : cols[r].hot;
      let i = Math.floor(a / binW);
      while (i < n && i * binW < b) {
        const lo = Math.max(a, i * binW), hi = Math.min(b, (i + 1) * binW);
        arr[i] += (hi - lo) / binW; i++;
      }
    };
    for (const [t, r, s] of ds.events) { add(r, lastS[r], lastT[r], t); lastT[r] = t; lastS[r] = s; }
    for (let r = 0; r < 3; r++) add(r, lastS[r], lastT[r], T);
    return cols;
  }

  function drawValveChart() {
    const cv = $("chart-valves");
    const { ctx, w, h } = setupCanvas(cv);
    const T = S.ds.duration, plotW = w - MARGIN.l - MARGIN.r;
    if (!S.valveCols || S.valveCols.w !== plotW || S.valveCols.ds !== S.dsKey) S.valveCols = { w: plotW, ds: S.dsKey, cols: computeValveCols(plotW) };
    ctx.clearRect(0, 0, w, h);
    const rowH = (h - MARGIN.t - MARGIN.b) / 3;
    ctx.font = "12px system-ui, sans-serif";
    for (let r = 0; r < 3; r++) {
      const mid = MARGIN.t + rowH * r + rowH / 2, amp = rowH / 2 - 3;
      ctx.fillStyle = css("--text"); ctx.textAlign = "right"; ctx.textBaseline = "middle";
      ctx.fillText(M.REACTORS[r], MARGIN.l - 8, mid);
      const { cold, hot } = S.valveCols.cols[r];
      ctx.fillStyle = css("--cold");
      for (let i = 0; i < cold.length; i++) if (cold[i] > 0) ctx.fillRect(MARGIN.l + i, mid - cold[i] * amp, 1, cold[i] * amp);
      ctx.fillStyle = css("--hot");
      for (let i = 0; i < hot.length; i++) if (hot[i] > 0) ctx.fillRect(MARGIN.l + i, mid, 1, hot[i] * amp);
      ctx.strokeStyle = css("--line"); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(MARGIN.l, mid + 0.5); ctx.lineTo(w - MARGIN.r, mid + 0.5); ctx.stroke();
    }
    ctx.fillStyle = css("--muted"); ctx.font = "11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const t of timeTicks(T)) ctx.fillText(dateLabel(t, false).slice(0, 5), MARGIN.l + (t / T) * plotW, h - MARGIN.b + 6);
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = css("--cold"); ctx.fillRect(w - MARGIN.r + 6, MARGIN.t + 8, 10, 8);
    ctx.fillStyle = css("--text"); ctx.fillText("frío", w - MARGIN.r + 20, MARGIN.t + 12);
    ctx.fillStyle = css("--hot"); ctx.fillRect(w - MARGIN.r + 6, MARGIN.t + 26, 10, 8);
    ctx.fillStyle = css("--text"); ctx.fillText("caliente", w - MARGIN.r + 20, MARGIN.t + 30);
    const xc = MARGIN.l + (S.t / T) * plotW;
    ctx.strokeStyle = css("--text"); ctx.beginPath(); ctx.moveTo(xc, MARGIN.t); ctx.lineTo(xc, h - MARGIN.b); ctx.stroke();
  }

  function chartTimeFromEvent(ev, cv) {
    const box = cv.getBoundingClientRect(), x = ev.clientX - box.left;
    const plotW = box.width - MARGIN.l - MARGIN.r;
    return Math.max(0, Math.min(1, (x - MARGIN.l) / plotW)) * S.ds.duration;
  }
  function setupChartInteraction() {
    for (const id of ["chart-vol", "chart-valves"]) {
      const cv = $(id);
      cv.addEventListener("click", (ev) => { S.t = chartTimeFromEvent(ev, cv); S.view = null; S.dirtyCharts = true; });
    }
    const cv = $("chart-vol"), tip = $("chart-tip");
    cv.addEventListener("mousemove", (ev) => {
      const t = chartTimeFromEvent(ev, cv);
      const box = cv.getBoundingClientRect();
      tip.innerHTML = `<b>${dateLabel(t)}</b><br>Caliente: ${fmt(gridAt(S.sim.grid.vh, t), 2)} L<br>Frío: ${fmt(gridAt(S.sim.grid.vc, t), 2)} L<br>Traspaso acumulado: ${fmtSigned(gridAt(S.sim.grid.net, t), 2)} L`;
      const x = ev.clientX - box.left;
      tip.style.left = `${Math.min(x + 14, box.width - 190)}px`;
      tip.style.top = `${ev.clientY - box.top + 12}px`;
      tip.hidden = false;
    });
    cv.addEventListener("mouseleave", () => (tip.hidden = true));
  }

  // ---------- Tablas de análisis ----------
  function classLabel(k) {
    const nc = +k[0], nh = +k[2];
    if (!nc && !nh) return "Nadie enfría ni calienta";
    const parts = [];
    if (nc) parts.push(`${nc} ${nc === 1 ? "enfría" : "enfrían"}`);
    if (nh) parts.push(`${nh} ${nh === 1 ? "calienta" : "calientan"}`);
    return parts.join(" · ");
  }
  function renderAnalysis() {
    const sim = S.sim;
    const rows = Object.entries(sim.byClass).sort((a, b) => Math.abs(b[1].toCold) - Math.abs(a[1].toCold));
    $("by-class").innerHTML = "<tr><th>Estado</th><th class='num'>% del tiempo</th><th class='num'>Al baño frío (L)</th><th class='num'>Tasa mientras ocurre (mL/h)</th></tr>" +
      rows.map(([k, v]) => `<tr><td>${classLabel(k)}</td><td class="num">${fmt((100 * v.time) / sim.duration, 1)}</td><td class="num">${fmtSigned(v.toCold, 2)}</td><td class="num">${fmtSigned(v.time ? (v.toCold / v.time) * 3.6e6 : 0, 1)}</td></tr>`).join("") +
      `<tr><td><b>Total</b></td><td class="num">100</td><td class="num"><b>${fmtSigned(sim.cumNet, 2)}</b></td><td class="num">${fmtSigned((sim.cumNet / sim.duration) * 3.6e6, 1)}</td></tr>`;
    const leaks = sim.leaks.slice().sort((a, b) => b.forward + b.reverse - (a.forward + a.reverse)).slice(0, 8);
    $("by-valve").innerHTML = "<tr><th>Solenoide</th><th class='num'>Sentido normal (L)</th><th class='num'>Sentido contrario (L)</th></tr>" +
      leaks.map((l) => `<tr><td>${l.name}</td><td class="num">${fmt(l.forward, 2)}</td><td class="num">${fmt(l.reverse, 2)}</td></tr>`).join("") +
      "<tr><td colspan='3' class='muted'>Sentido normal: IN línea → caja; OUT caja → retorno.</td></tr>";
  }

  function renderScenarios() {
    const base = Object.assign({}, S.params);
    const p = S.model.p;
    const list = [
      ["Actual (parámetros de abajo)", {}],
      ["Antirretorno en las ramas IN", { checkIn: true }],
      ["Antirretorno en las ramas IN y OUT", { checkIn: true, checkOut: true }],
      ["Purga abierta durante la fermentación", { purgeOpen: true }],
    ];
    if (p.pumpHeadHot !== p.pumpHeadCold) {
      const avg = (p.pumpHeadHot + p.pumpHeadCold) / 2;
      list.push(["Igualar la presión de las bombas", { pumpHeadHot: avg, pumpHeadCold: avg }]);
    }
    list.push(["Bomba caliente 0,5 m más fuerte (sensibilidad)", { pumpHeadHot: p.pumpHeadHot + 0.5 }]);
    const rows = list.map(([name, change]) => {
      try {
        const m = M.buildModel(Object.assign({}, base, change));
        const sim = M.simulate(m, S.ds);
        const sol = M.solveState(m, [1, 1, 1], [p.bathInitialVolume, p.bathInitialVolume], [1, 1, 1]);
        const q = [0, 1, 2].map((r) => sol.flows[m.elements.find((e) => e.kind === "jacket" && e.r === r).id]);
        const over = sim.overflowAt ? `sí, el ${dateLabel(sim.overflowAt.t)} (${sim.overflowAt.c === COLD ? "frío" : "caliente"})` : "no";
        return `<tr><td>${name}</td><td class="num">${fmtSigned(sim.cumNet, 2)}</td><td class="num">${fmtSigned((sim.cumNet / sim.duration) * 86400, 2)}</td><td class="num">${q.map((x) => fmt(x, 2)).join(" / ")}</td><td>${over}</td></tr>`;
      } catch (err) {
        return `<tr><td>${name}</td><td colspan="4" class="error">${err.message}</td></tr>`;
      }
    });
    $("scenarios").innerHTML = "<tr><th>Escenario</th><th class='num'>Traspaso al frío (L)</th><th class='num'>L por día</th><th class='num'>Caudal por chaqueta con los 3 enfriando (F1 / F2 / F3, L/min)</th><th>¿Rebalsa?</th></tr>" + rows.join("");
  }

  // ---------- Parámetros ----------
  function buildParams() {
    const grid = $("param-grid");
    grid.innerHTML = "";
    for (const d of PARAMS) {
      const scale = d.scale || 1;
      const wrap = document.createElement("div");
      wrap.className = "param";
      wrap.innerHTML = `<label for="p-${d.key}"><span>${d.label}<span class="tag ${d.tag === "medido" ? "medido" : ""}">${d.tag}</span></span><span class="val" id="v-${d.key}"></span></label>
        <input type="range" id="p-${d.key}" min="${d.min}" max="${d.max}" step="${d.step}">`;
      grid.appendChild(wrap);
      const input = wrap.querySelector("input");
      input.value = S.params[d.key] * scale;
      const show = () => ($(`v-${d.key}`).textContent = `${fmt(+input.value, d.d)} ${d.unit}`);
      show();
      input.addEventListener("input", () => { show(); S.params[d.key] = +input.value / scale; scheduleRebuild(); });
    }
    for (const d of TOGGLES) {
      const wrap = document.createElement("div");
      wrap.className = "param toggle";
      wrap.innerHTML = `<label><input type="checkbox" id="p-${d.key}"> ${d.label}</label>`;
      grid.appendChild(wrap);
      const input = wrap.querySelector("input");
      input.checked = !!S.params[d.key];
      input.addEventListener("change", () => { S.params[d.key] = input.checked; scheduleRebuild(); });
    }
  }
  let rebuildTimer = null;
  function scheduleRebuild() { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 120); }

  // ---------- Bucle principal ----------
  let lastFrame = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (S.model && S.sim) {
      if (S.playing && !S.demo) {
        S.t = Math.min(S.ds.duration, S.t + dt * S.speed);
        if (S.t >= S.ds.duration) setPlaying(false);
        S.view = null;
      }
      if (!S.view || S.demo) S.view = computeView(now);
      renderPlant(dt);
      if (now - S.lastChart > 120 || S.dirtyCharts) {
        renderSide(); renderClock();
        drawVolChart(); drawValveChart();
        S.lastChart = now; S.dirtyCharts = false;
      }
    }
    requestAnimationFrame(frame);
  }
  function setPlaying(on) {
    S.playing = on;
    $("play").textContent = on ? "❚❚" : "▶";
    $("play").setAttribute("aria-label", on ? "Pausar" : "Reproducir");
  }

  function selectDataset(key) {
    S.dsKey = key; S.ds = DATA[key]; S.t = 0; S.view = null; S.valveCols = null;
    $("seek").max = S.ds.duration;
    rebuild();
  }

  function init() {
    S.params = Object.assign({}, M.DEFAULTS);
    const sel = $("dataset");
    for (const [k, d] of Object.entries(DATA)) {
      const o = document.createElement("option");
      o.value = k; o.textContent = `${d.label} · ${fmt(d.duration / 86400, 0)} días`;
      sel.appendChild(o);
    }
    sel.value = S.dsKey;
    sel.addEventListener("change", () => selectDataset(sel.value));
    $("play").addEventListener("click", () => setPlaying(!S.playing));
    $("speed").addEventListener("change", (e) => (S.speed = +e.target.value));
    $("seek").addEventListener("input", (e) => { S.t = +e.target.value; S.view = null; S.dirtyCharts = true; });
    $("fill-demo").addEventListener("click", () => {
      setPlaying(false);
      S.demo = { start: performance.now(), series: M.simulateFill(S.model, 0, COLD, 45) };
    });
    $("reset").addEventListener("click", () => { S.params = Object.assign({}, M.DEFAULTS); buildParams(); rebuild(); });
    window.addEventListener("resize", () => (S.dirtyCharts = true));
    buildParams();
    setupChartInteraction();
    selectDataset(S.dsKey);
    requestAnimationFrame(frame);
  }
  init();
})();
