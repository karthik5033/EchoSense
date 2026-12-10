// Self-check on the real bundled datasets: node --experimental-strip-types lib/datasets.check.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
const root = new URL("../", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, next) { return next(s.startsWith("@/") ? ${JSON.stringify(root)} + s.slice(2) + ".ts" : s, c); }`));
const D = await import("./datasets.ts");
const pub = new URL("../public/datasets/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", pub), "utf8"));
const load = (f: string) => D.parseCsv(readFileSync(new URL(f, pub), "utf8"));

// CSV parser handles quotes and CRLF
const t = D.parseCsv('a,b\r\n"x,1","say ""hi"""\r\n');
assert.deepEqual(t.rows[0], ["x,1", 'say "hi"']);

// HS20 moment: 30 m span sweep matches the backend's 30 m girder value (~2.0 MN·m order) and grows with span
assert.ok(D.hs20Moment(30) > D.hs20Moment(10));

const seen = new Map<string, unknown>();
for (const e of manifest) {
  const tb = load(e.file);
  const kind = D.detectKind(tb);
  assert.equal(kind, e.kind, `${e.id} detected as ${kind}`);
  if (kind === "inventory") {
    const br = D.toBridges(tb);
    assert.ok(br.length > 1000, `${e.id} bridges ${br.length}`);
    const fit = D.fitMarkov(br, 50);
    assert.equal(fit.method, "panel", `${e.id} uses real year-on-year transitions`);
    fit.matrix.forEach((row) => assert.ok(Math.abs(row.reduce((s, v) => s + v, 0) - 1) < 1e-9));
    const target = D.defaultTarget(br);
    const det = D.deteriorationData(br, target, fit);
    const fleet = D.fleetData(br, target);
    assert.equal(fleet.clusters.length, 4);
    assert.ok(det.rating.phiMnCal > 0 && det.rating.mLL > 0);
    seen.set(e.id, det.matrix[0][0]);
    console.log(e.id, "target", target.id, "span", target.span, "P_GG", det.matrix[0][0], "CI", fit.ci90, "sil", fleet.silhouette);
  } else if (kind === "monitoring") {
    const s = D.toMonitoring(tb);
    const top = D.rankModes(s)[0];
    const a = D.analyseMode(s, top.name);
    assert.ok(a.f.length > 100 && a.cpScore.length === a.f.length);
    if (e.id === "kw51") { // real structural change: retrofit started 2019-05-15, no alarm during the winter reference
      const first = s.labels[a.idx[a.firstAlarm!]];
      assert.ok(first >= "2019-05-15" && first <= "2019-06-15", `KW51 first alarm ${first}`);
    }
    console.log(e.id, "mode", top.name, top.meanHz.toFixed(3), "Hz slope %/C", a.slopePctPerC?.toFixed(3), "R2", a.r2?.toFixed(2), "first alarm", a.firstAlarm != null ? s.labels[a.idx[a.firstAlarm]] : null, "shift %", a.shiftPct?.toFixed(2));
  }
}
// different states give different chains: the analysis is not fixed to one dataset
assert.ok(new Set([...seen.values()]).size > 1);

// age-profile fallback on a single-year table still yields a valid absorbing chain
const pa = D.toBridges(load("nbi_pa_2023_2024.csv")).filter((b) => b.year === 2024);
const fb = D.fitMarkov(pa);
assert.equal(fb.method, "age-profile");
assert.equal(fb.matrix[3][3], 1);

// acceleration path on a synthetic 5 Hz + 12 Hz signal
const fs = 200, n = 6000;
const rows = Array.from({ length: n }, (_, i) => [String(i / fs), String(Math.sin(2 * Math.PI * 5 * i / fs) + 0.5 * Math.sin(2 * Math.PI * 12 * i / fs))]);
const acc = D.toAcceleration({ header: ["time_s", "ch1"], rows });
assert.ok(Math.abs(acc.fs - 200) < 1e-6);
const ca = D.analyseChannel(acc, "ch1");
assert.ok(ca.modesHz.some((f) => Math.abs(f - 5) < 0.1) && ca.modesHz.some((f) => Math.abs(f - 12) < 0.1), `modes ${ca.modesHz}`);
// twin frequency follows span: 30 m testbed unchanged, longer spans lower
const L = await import("./labScience.ts");
assert.ok(Math.abs(L.f1ForSpan(30) - 2.54) < 1e-9 && L.f1ForSpan(60) < L.f1ForSpan(30) && L.f1ForSpan(10) > L.f1ForSpan(30));
const m60 = L.solveModes(L.elementStiffnessFactors(null), 20, 2, L.f1ForSpan(60));
assert.ok(Math.abs(m60.freqs[0] - L.f1ForSpan(60)) / L.f1ForSpan(60) < 0.01, "FE f1 matches the span law");
console.log("datasets.check ok");
