// Verificaciones básicas del modelo hidráulico.  Uso: node digital_twin/check_model.js
"use strict";
const fs = require("fs");
const path = require("path");
const M = require("./model.js");

const window = {};
new Function("window", fs.readFileSync(path.join(__dirname, "data", "valvulas.js"), "utf8"))(window);
const data = window.VALVE_DATASETS.lab022_024;

let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FALLA"} ${msg}`); if (!ok) failed++; };
const fmt = (x, d = 3) => x.toFixed(d);

// 1) Llenado de una chaqueta vacía ≈ fillTime.
const base = M.buildModel();
const fill = M.simulateFill(base, 0, M.COLD, 60);
const tFull = fill.find((s) => s.fill >= 1).t;
check(Math.abs(tFull - 30) <= 2, `chaqueta F1 vacía se llena en ${tFull} s (objetivo 30 s)`);
const qFull = fill[fill.length - 1].q;
console.log(`      caudal de llenado ${fmt(fill[0].q, 2)} L/min, caudal ya llena ${fmt(qFull, 2)} L/min`);

// 2) Caudal por chaqueta con 1 y 3 enfriando, purga cerrada y abierta.
for (const purgeOpen of [false, true]) {
  const m = M.buildModel({ purgeOpen });
  const jet = (st) => {
    const sol = M.solveState(m, st, [10, 10], [1, 1, 1]);
    return [0, 1, 2].map((r) => sol.flows[m.elements.find((e) => e.kind === "jacket" && e.r === r).id]);
  };
  console.log(`      purga ${purgeOpen ? "abierta" : "cerrada"}: solo F1 enfría → ${jet([1, 0, 0]).map((q) => fmt(q, 2))} L/min; ` +
    `los 3 enfrían → ${jet([1, 1, 1]).map((q) => fmt(q, 2))} L/min`);
}

// 3) Sin fugas no hay traspaso; con fugas el agua total se conserva.
const noLeak = M.simulate(M.buildModel({ leakForward: 0 }), data);
check(Math.abs(noLeak.cumNet) < 1e-3, `sin fugas el traspaso neto es ${fmt(noLeak.cumNet, 6)} L`);
const sim = M.simulate(base, data);
const g = sim.grid, last = g.t.length - 1;
const total0 = g.vh[0] + g.vc[0], total1 = g.vh[last] + g.vc[last] + sim.overflow[0] + sim.overflow[1];
check(Math.abs(total1 - total0) < 1e-6, `agua total conservada (Δ = ${total1 - total0} L)`);
console.log(`      traspaso neto al baño frío: ${fmt(sim.cumNet, 2)} L en ${fmt(sim.duration / 86400, 1)} d; ${sim.solves} soluciones`);
console.log("      por tipo de estado (f = enfriando, c = calentando):");
for (const [k, v] of Object.entries(sim.byClass).sort((a, b) => b[1].time - a[1].time)) {
  console.log(`        ${k}: ${fmt((100 * v.time) / sim.duration, 1)} % del tiempo, ${fmt(v.toCold, 3)} L al frío`);
}

// 4) Sensibilidad: bomba caliente más fuerte.
for (const dH of [0.5, 1.0]) {
  const s = M.simulate(M.buildModel({ pumpHeadHot: 2.5 + dH }), data);
  console.log(`      bomba caliente +${dH} m: traspaso ${fmt(s.cumNet, 2)} L`);
}
process.exit(failed ? 1 : 0);
