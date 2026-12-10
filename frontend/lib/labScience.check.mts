// Self-check: node --experimental-strip-types lib/labScience.check.mts
import assert from "node:assert/strict";
import { register } from "node:module";
// map the "@/..." alias to ../*.ts so node can load the app's modules directly
const root = new URL("../", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, next) { return next(s.startsWith("@/") ? ${JSON.stringify(root)} + s.slice(2) + ".ts" : s, c); }`));
const S = await import("./labScience.ts");

const healthy = S.solveModes(S.elementStiffnessFactors(null), 20);
// FE vs analytic f_n = n^2 f1 for a simply-supported beam
healthy.freqs.forEach((f, i) => assert.ok(Math.abs(f / (2.54 * (i + 1) ** 2) - 1) < 0.01, `mode ${i + 1}: ${f}`));
const dmg = S.solveModes(S.elementStiffnessFactors({ location: 0.5, severity: 0.4, width: 0.1 }), 20);
assert.ok(dmg.freqs[0] < healthy.freqs[0], "damage lowers f1");
const di = S.curvatureDamageIndex(healthy, dmg);
const peak = (di.indexOf(Math.max(...di)) + 0.5) / S.N_ELEM;
assert.ok(Math.abs(peak - 0.5) <= 0.05, `curvature index localises damage at ${peak}`);
const dmg2 = S.solveModes(S.elementStiffnessFactors({ location: 0.25, severity: 0.4, width: 0.1 }), 20);
const p2 = S.curvatureDamageIndex(healthy, dmg2);
assert.ok(Math.abs((p2.indexOf(Math.max(...p2)) + 0.5) / S.N_ELEM - 0.25) <= 0.05, "localises at quarter span");
// 15% loss at 0.8 L is still found
const p3 = S.curvatureDamageIndex(healthy, S.solveModes(S.elementStiffnessFactors({ location: 0.8, severity: 0.15, width: 0.1 }), 20));
assert.ok(Math.abs((p3.indexOf(Math.max(...p3)) + 0.5) / S.N_ELEM - 0.8) <= 0.05, "localises a mild loss");
const defl = S.staticDeflection(S.elementStiffnessFactors(null), [{ x: 0.5, p: 1 }]);
assert.ok(Math.abs(defl[S.N_ELEM / 2] - 1) < 1e-6, `midspan deflection ${defl[15]}`);

// FFT peak on a pure tone
const tone = Array.from({ length: 6000 }, (_, i) => Math.sin(2 * Math.PI * 2.47 * i / 200));
const { df, psd } = S.welchPSD(tone);
assert.ok(Math.abs(S.peakFrequency(psd, df, 1, 4) - 2.47) < 0.02);

// Rips: circle has one long H1 bar, noise does not
const circle = Array.from({ length: 40 }, (_, i) => [Math.cos(i / 40 * 2 * Math.PI), Math.sin(i / 40 * 2 * Math.PI)]);
const pc = S.ripsPersistence(circle, 2.1).filter((p) => p.dim === 1);
const longest = Math.max(...pc.map((p) => p.death - p.birth));
assert.ok(longest > 1.2, `circle H1 ${longest}`);
assert.equal(pc.filter((p) => p.death - p.birth > 0.5).length, 1);
assert.equal(S.ripsPersistence(circle, 2.1).filter((p) => p.dim === 0).length, 39);

// BOCD finds a mean shift
const xs = Array.from({ length: 200 }, (_, i) => (i < 120 ? 0 : 3) + Math.sin(i * 12.9898) * 0.5);
const b = S.bocd(xs);
const first = b.cpScore.findIndex((s, i) => i > 20 && s > 0.5);
assert.ok(first >= 120 && first < 130, `bocd alarm at ${first}`);

// Markov: backend reports 82.6 yr from Fair-high
const P = [[0.95569, 0.04082, 0.00349, 0], [0, 0.96089, 0.03692, 0.00219], [0, 0, 0.98345, 0.01655], [0, 0, 0, 1]];
const t = S.expectedTimeToAbsorb(P);
assert.ok(Math.abs(t[1] - 82.6) < 0.5, `E[T] ${t[1]}`);
const dist = S.propagate(P, 1, 50);
assert.ok(Math.abs(dist[50].reduce((s, v) => s + v, 0) - 1) < 1e-9);
// rating reproduces the JSON
const rf = S.ratingFactor({ phiMn: 6875, mDC: 1499.57, mDW: 418.18, mLL: 3691.94 });
assert.ok(Math.abs(rf.inventory - 0.677) < 0.002 && Math.abs(rf.operating - 0.877) < 0.002);

// Monitoring: compensated stream should catch a 30% zone loss, few false alarms
const t0 = Date.now();
const m = S.simulateMonitoring({ days: 365, onsetDay: 220, severity: 0.5, location: 0.5, progressive: false, trainDays: 120, seed: 11 });
console.log("monitor ms", Date.now() - t0, "temp r2", m.tempModel.r2.toFixed(3), JSON.stringify({ comp: { ...m.alarms.comp, alarmDays: m.alarms.comp.alarmDays.length }, raw: { ...m.alarms.raw, alarmDays: m.alarms.raw.alarmDays.length }, topo: { ...m.alarms.topo, alarmDays: m.alarms.topo.alarmDays.length } }));
console.log("f1 healthy summer vs damaged", m.days[200].f1.toFixed(3), m.days[230].f1.toFixed(3), "zcomp", m.days[200].zComp.toFixed(2), m.days[230].zComp.toFixed(2));
assert.ok(m.alarms.comp.delay !== null && m.alarms.comp.delay < 15, "compensated detects");
console.log("labScience self-check passed");
{
  // frequency-only inverse: minimum at the true zone or its mirror (symmetric beam)
  const h = S.solveModes(S.elementStiffnessFactors(null), 20);
  const d = S.solveModes(S.elementStiffnessFactors({ location: 0.3, severity: 0.3, width: 0.1 }), 20);
  const rows = S.frequencyLocalisation(h, d.freqs);
  const best = rows.reduce((a, b) => (b.cost < a.cost ? b : a));
  assert.ok(Math.min(Math.abs(best.x - 0.3), Math.abs(best.x - 0.7)) <= 0.05, `inverse best x ${best.x}`);
  assert.ok(best.severity > 0.15 && best.severity < 0.45, `inverse severity ${best.severity}`);
  console.log("inverse problem ok: x", best.x.toFixed(3), "s", best.severity.toFixed(3));
}
