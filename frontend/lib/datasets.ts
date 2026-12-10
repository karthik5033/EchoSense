// Dataset-driven analytics: every number here is computed from the loaded/uploaded table, nothing is fixed to one bridge.
// Three dataset kinds are recognised from the header:
//   inventory    – NBI-style bridge table (one row per bridge-year)          -> fleet clusters, Markov chain, LRFR rating
//   monitoring   – time series of tracked modal frequencies (+ temperature)   -> temperature model, BOCD change detection
//   acceleration – raw accelerometer channels with a time column              -> PSD modes, Takens/H0 topology, BOCD on RMS
import type { Fleet3DData, FleetCluster } from "@/components/lab/Fleet3D";
import type { DeteriorationLabData } from "@/components/lab/DeteriorationLab";
import { bocd, expectedTimeToAbsorb, peakFrequency, welchPSD } from "@/lib/labScience";
import { chooseTau, h0Deaths, persistenceEntropy, standardize, takensEmbed } from "@/lib/beamDemo";

// ---------------------------------------------------------------- CSV
export interface Table { header: string[]; rows: string[][] }

/** RFC-4180-ish CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): Table {
  const out: string[][] = [];
  let row: string[] = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") out.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); out.push(row); }
  const header = (out.shift() ?? []).map((h) => h.trim().replace(/^'|'$/g, ""));
  return { header, rows: out };
}

const num = (s: string | undefined) => {
  if (s == null) return NaN;
  const t = s.trim().replace(/^'|'$/g, "");
  return t === "" || t.toLowerCase() === "nan" ? NaN : Number(t);
};
const col = (t: Table, ...names: string[]) => {
  for (const n of names) { const i = t.header.indexOf(n); if (i >= 0) return i; }
  return -1;
};
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
const sd = (v: number[]) => { const m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))); };
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- kind detection
export type DatasetKind = "inventory" | "monitoring" | "acceleration" | "unknown";
const FREQ_RE = /^(freq|f)_?(mode)?_?\d+.*(hz)?$|freq.*hz/i;

export function detectKind(t: Table): DatasetKind {
  const h = new Set(t.header);
  if (h.has("STRUCTURE_NUMBER_008") && (h.has("LOWEST_RATING") || h.has("DECK_COND_058") || h.has("SUPERSTRUCTURE_COND_059"))) return "inventory";
  if (t.header.some((c) => FREQ_RE.test(c))) return "monitoring";
  const numericCols = t.header.filter((_, i) => t.rows.slice(0, 20).every((r) => Number.isFinite(num(r[i]))));
  return numericCols.length >= 2 ? "acceleration" : "unknown";
}

// ================================================================ 1. INVENTORY
export interface Bridge {
  id: string; year: number; built: number; age: number; span: number; width: number; adt: number;
  truckPct: number; kind: string; lowest: number; invTons: number; opTons: number; rehab: number;
}
export const STATE4 = ["Good (>=7)", "Fair-high (6)", "Fair-low (5)", "Poor (<=4)"];
export const state4 = (r: number) => (r >= 7 ? 0 : r === 6 ? 1 : r === 5 ? 2 : 3);
export const condition3 = (r: number) => (r >= 7 ? "Good" : r >= 5 ? "Fair" : "Poor");
const KIND: Record<string, string> = { "1": "Concrete", "2": "Concrete cont.", "3": "Steel", "4": "Steel cont.", "5": "Prestressed", "6": "Prestressed cont.", "7": "Wood", "8": "Masonry", "9": "Aluminium/iron" };

/** Rows -> bridges. Condition = NBI LOWEST_RATING, else min of deck/super/sub/culvert ratings (FHWA rule). */
export function toBridges(t: Table, fallbackYear = new Date().getFullYear()): Bridge[] {
  const c = (n: string) => col(t, n);
  const iY = col(t, "DATA_YEAR", "YEAR"), iCond = [c("DECK_COND_058"), c("SUPERSTRUCTURE_COND_059"), c("SUBSTRUCTURE_COND_060"), c("CULVERT_COND_062")];
  const out: Bridge[] = [];
  for (const r of t.rows) {
    const id = (r[c("STRUCTURE_NUMBER_008")] ?? "").trim().replace(/^'|'$/g, "");
    let lowest = num(r[c("LOWEST_RATING")]);
    if (!Number.isFinite(lowest)) {
      const v = iCond.filter((i) => i >= 0).map((i) => num(r[i])).filter(Number.isFinite);
      lowest = v.length ? Math.min(...v) : NaN;
    }
    const year = iY >= 0 ? num(r[iY]) : fallbackYear, built = num(r[c("YEAR_BUILT_027")]);
    if (!id || !Number.isFinite(lowest) || !Number.isFinite(built)) continue;
    out.push({
      id, year, built, age: year - built,
      span: num(r[c("MAX_SPAN_LEN_MT_048")]), width: num(r[c("DECK_WIDTH_MT_052")]), adt: num(r[c("ADT_029")]),
      truckPct: num(r[c("PERCENT_ADT_TRUCK_109")]) || 0, kind: KIND[(r[c("STRUCTURE_KIND_043A")] ?? "").trim()] ?? "Other",
      lowest, invTons: num(r[c("INVENTORY_RATING_066")]), opTons: num(r[c("OPERATING_RATING_064")]), rehab: num(r[c("YEAR_RECONSTRUCTED_106")]),
    });
  }
  return out;
}

/** Latest record per bridge. */
export function latest(bridges: Bridge[]): Bridge[] {
  const m = new Map<string, Bridge>();
  for (const b of bridges) { const o = m.get(b.id); if (!o || b.year > o.year) m.set(b.id, b); }
  return [...m.values()];
}

export function conditionShares(bridges: Bridge[]) {
  const s = { Good: 0, Fair: 0, Poor: 0 };
  bridges.forEach((b) => s[condition3(b.lowest) as keyof typeof s]++);
  const n = bridges.length || 1;
  return { Good: s.Good / n, Fair: s.Fair / n, Poor: s.Poor / n };
}

/** Share of each 4-state per 10-year age bin (the empirical deterioration curve of this dataset). */
export function conditionByAge(bridges: Bridge[], bin = 10) {
  const bins = new Map<number, number[]>();
  for (const b of bridges) {
    if (b.age < 0 || b.age > 150) continue;
    const k = Math.floor(b.age / bin) * bin;
    const a = bins.get(k) ?? [0, 0, 0, 0]; a[state4(b.lowest)]++; bins.set(k, a);
  }
  return [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([age, c]) => {
    const n = c.reduce((s, v) => s + v, 0);
    return { age, n, good: c[0] / n, fairHigh: c[1] / n, fairLow: c[2] / n, poor: c[3] / n };
  });
}

export interface MarkovFit { matrix: number[][]; nTransitions: number; method: "panel" | "age-profile"; ci90: [number, number]; interventionsRemoved: number }

function matrixFromCounts(counts: number[][]): number[][] {
  // backend estimator: upper-triangular, +1e-6 smoothing on reachable states, Poor absorbing
  return counts.map((row, i) => {
    if (i === row.length - 1) return row.map((_, j) => (j === i ? 1 : 0));
    const c = row.map((v, j) => (j < i ? 0 : v + 1e-6));
    const s = c.reduce((a, b) => a + b, 0);
    return s > 1e-5 ? c.map((v) => v / s) : row.map((_, j) => (j === i ? 1 : 0));
  });
}

/** Year-on-year transitions of the same bridge. Improvements (repairs) are removed as interventions, as in the backend. */
export function panelTransitions(bridges: Bridge[]): { from: number; to: number }[] {
  const by = new Map<string, Bridge[]>();
  bridges.forEach((b) => by.set(b.id, [...(by.get(b.id) ?? []), b]));
  const tr: { from: number; to: number }[] = [];
  for (const recs of by.values()) {
    recs.sort((a, b) => a.year - b.year);
    for (let i = 1; i < recs.length; i++) if (recs[i].year - recs[i - 1].year === 1) tr.push({ from: state4(recs[i - 1].lowest), to: state4(recs[i].lowest) });
  }
  return tr;
}

/**
 * Cross-sectional fallback for single-year tables: fit adjacent-step annual probabilities p0,p1,p2 so that
 * e0 * P^age reproduces the observed state mix per age bin (weighted least squares, coordinate search).
 * shortcut: assumes every bridge started Good and ignores repairs; a multi-year panel is always preferred.
 */
export function fitAgeProfile(bridges: Bridge[]): number[][] {
  const bins = conditionByAge(bridges, 5);
  const build = (p: number[]) => [[1 - p[0], p[0], 0, 0], [0, 1 - p[1], p[1], 0], [0, 0, 1 - p[2], p[2]], [0, 0, 0, 1]];
  const loss = (p: number[]) => {
    const P = build(p);
    let d = [1, 0, 0, 0], t = 0, err = 0;
    for (const b of bins) {
      const target = b.age + 2.5;
      while (t < target) { d = d.map((_, j) => d.reduce((s, x, i) => s + x * P[i][j], 0)); t++; }
      const obs = [b.good, b.fairHigh, b.fairLow, b.poor];
      err += b.n * obs.reduce((s, o, j) => s + (o - d[j]) ** 2, 0);
    }
    return err;
  };
  let p = [0.05, 0.05, 0.05], best = loss(p);
  for (let step = 0.02; step > 1e-4; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (let k = 0; k < 3; k++) for (const s of [step, -step]) {
        const q = [...p]; q[k] = Math.min(0.5, Math.max(1e-4, q[k] + s));
        const l = loss(q);
        if (l < best) { best = l; p = q; improved = true; }
      }
    }
  }
  return build(p);
}

export function fitMarkov(bridges: Bridge[], bootstrap = 200): MarkovFit {
  const all = panelTransitions(bridges);
  const natural = all.filter((t) => t.to >= t.from);
  if (natural.length >= 30) {
    const count = (ts: typeof natural) => { const c = STATE4.map(() => STATE4.map(() => 0)); ts.forEach((t) => c[t.from][t.to]++); return c; };
    const matrix = matrixFromCounts(count(natural));
    const r = rng(11), boots: number[] = [];
    for (let b = 0; b < bootstrap; b++) {
      const s = Array.from({ length: natural.length }, () => natural[Math.floor(r() * natural.length)]);
      // shortcut: a resample with no exits from a state makes it near-absorbing; cap at 300 yr so the CI stays readable
      const t = Math.min(300, expectedTimeToAbsorb(matrixFromCounts(count(s)))[0]);
      if (Number.isFinite(t)) boots.push(t);
    }
    boots.sort((a, b) => a - b);
    const q = (p: number) => Math.round(boots[Math.floor(p * (boots.length - 1))] ?? NaN);
    return { matrix, nTransitions: natural.length, method: "panel", ci90: [q(0.05), q(0.95)], interventionsRemoved: all.length - natural.length };
  }
  const matrix = fitAgeProfile(latest(bridges));
  const t = Math.round(expectedTimeToAbsorb(matrix)[0]);
  return { matrix, nTransitions: 0, method: "age-profile", ci90: [t, t], interventionsRemoved: 0 };
}

// ---- k-means fleet clustering on (age, log span, log ADT, deck width), standardised
type Vec = number[];
const features = (b: Bridge): Vec => [b.age, Math.log10(Math.max(1, b.span)), Math.log10(Math.max(1, b.adt)), b.width];

export function kmeans(X: Vec[], k: number, seed = 42, iters = 60): { labels: number[]; centers: Vec[] } {
  const r = rng(seed), d2 = (a: Vec, b: Vec) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  const centers: Vec[] = [X[Math.floor(r() * X.length)]];
  while (centers.length < k) { // k-means++
    const w = X.map((x) => Math.min(...centers.map((c) => d2(x, c))));
    let u = r() * w.reduce((s, v) => s + v, 0), i = 0;
    while (u > w[i] && i < X.length - 1) u -= w[i++];
    centers.push(X[i]);
  }
  let labels = new Array(X.length).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = X.map((x) => { let b = 0; centers.forEach((c, j) => { if (d2(x, c) < d2(x, centers[b])) b = j; }); return b; });
    const same = next.every((l, i) => l === labels[i]);
    labels = next;
    centers.forEach((_, j) => { const m = X.filter((_, i) => labels[i] === j); if (m.length) centers[j] = m[0].map((_, f) => mean(m.map((p) => p[f]))); });
    if (same && it > 0) break;
  }
  return { labels, centers };
}

export function silhouette(X: Vec[], labels: number[]): number {
  const d = (a: Vec, b: Vec) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
  const k = Math.max(...labels) + 1;
  const s = X.map((x, i) => {
    const avg = Array.from({ length: k }, (_, c) => { const m = X.filter((_, j) => labels[j] === c && j !== i); return m.length ? mean(m.map((y) => d(x, y))) : Infinity; });
    const a = avg[labels[i]], b = Math.min(...avg.filter((_, c) => c !== labels[i]));
    return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / Math.max(a, b) : 0;
  });
  return mean(s);
}

function calinskiHarabasz(X: Vec[], labels: number[], centers: Vec[]): number {
  const g = X[0].map((_, f) => mean(X.map((x) => x[f])));
  const d2 = (a: Vec, b: Vec) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  const k = centers.length, n = X.length;
  const B = centers.reduce((s, c, j) => s + labels.filter((l) => l === j).length * d2(c, g), 0);
  const W = X.reduce((s, x, i) => s + d2(x, centers[labels[i]]), 0);
  return (B / (k - 1)) / (W / Math.max(1, n - k));
}

export function fleetData(bridges: Bridge[], target: Bridge, k = 4): Fleet3DData {
  const pool = latest(bridges).filter((b) => [b.age, b.span, b.adt, b.width].every((v) => Number.isFinite(v) && v >= 0));
  const raw = pool.map(features);
  const mu = raw[0].map((_, f) => mean(raw.map((x) => x[f]))), sg = raw[0].map((_, f) => sd(raw.map((x) => x[f])) || 1);
  const z = (v: Vec) => v.map((x, f) => (x - mu[f]) / sg[f]);
  const X = raw.map(z);
  const r = rng(5), sampleIdx = X.map((_, i) => i).sort(() => r() - 0.5).slice(0, 600);
  const sweep = [2, 3, 4, 5, 6, 7, 8].map((kk) => {
    const km = kmeans(X, kk);
    return { k: kk, silhouette: +silhouette(sampleIdx.map((i) => X[i]), sampleIdx.map((i) => km.labels[i])).toFixed(3), ch: +calinskiHarabasz(X, km.labels, km.centers).toFixed(1) };
  });
  const km = kmeans(X, k);
  const clusters: FleetCluster[] = km.centers.map((_, j) => {
    const m = pool.filter((_, i) => km.labels[i] === j);
    const mats: Record<string, number> = {};
    m.forEach((b) => (mats[b.kind] = (mats[b.kind] ?? 0) + 1 / m.length));
    const top = Object.fromEntries(Object.entries(mats).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([kk, v]) => [kk, +v.toFixed(3)]));
    const sh = conditionShares(m);
    return { id: j, n: m.length, age: +mean(m.map((b) => b.age)).toFixed(1), span: +mean(m.map((b) => b.span)).toFixed(1), width: +mean(m.map((b) => b.width)).toFixed(1), adt: median(m.map((b) => b.adt)), materials: top, share: { Good: +sh.Good.toFixed(3), Fair: +sh.Fair.toFixed(3), Poor: +sh.Poor.toFixed(3) } };
  });
  const tz = z(features(target));
  const d2 = (a: Vec, b: Vec) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  const cluster = km.centers.reduce((best, c, j) => (d2(tz, c) < d2(tz, km.centers[best]) ? j : best), 0);
  const years = [...new Set(bridges.map((b) => b.year))].sort();
  return {
    clusters,
    sweep,
    silhouette: sweep.find((s) => s.k === k)?.silhouette ?? 0,
    bridge: { id: target.id, age: target.age, span: target.span, adt: target.adt, cluster },
    panel: { rows: bridges.length, bridges: pool.length, years: years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : `${years[0]}` },
  };
}

// ---- AASHTO rating for any span (same equations as backend/app/capacity/load_rating.py)
const HS20_AXLES = [35.6, 142.3, 142.3], HS20_SPACING = [4.27, 4.27], HS20_TONS = 32.66;
/** Max simply-supported moment (kN·m) under the HS20-44 truck, by sweeping the axle group across the span. */
export function hs20Moment(L: number): number {
  let best = 0;
  const total = HS20_SPACING[0] + HS20_SPACING[1];
  for (let s = 0; s <= 300; s++) {
    const xf = (s / 300) * (L + total);
    const pos = [xf, xf - HS20_SPACING[0], xf - total];
    for (let g = 0; g <= 200; g++) {
      const z = (g / 200) * L;
      let m = 0;
      pos.forEach((a, i) => { if (a >= 0 && a <= L) m += HS20_AXLES[i] * (z <= a ? (z * (L - a)) / L : (a * (L - z)) / L); });
      if (m > best) best = m;
    }
  }
  return best;
}

/**
 * Per-girder LRFR inputs for a bridge of span L. Dead/live load moments use the project's ASSUMED girder section
 * (config/bridge_config.yaml). Uncalibrated phi·Mn assumes the girder was designed to exactly RF_inv = 1 for HS20;
 * calibrated phi·Mn back-solves RF_inv = NBI Item 066 / 32.66 t, as the backend does.
 */
export function ratingInputs(b: Bridge) {
  const L = Math.max(3, b.span || 10), S = 2.7, g = 9.81;
  const wDC = (S * 0.22 * 2450 * g) / 1000 + 3.2, wDW = (S * 0.08 * 2300 * g) / 1000;
  const mDC = (wDC * L * L) / 8, mDW = (wDW * L * L) / 8;
  const mLL = hs20Moment(L) * 1.33 * (S / 1.676);
  const base = 1.25 * mDC + 1.5 * mDW;
  const nbiRfInv = Number.isFinite(b.invTons) && b.invTons > 0 ? b.invTons / HS20_TONS : 1;
  return { phiMnUncal: base + 1.75 * mLL, phiMnCal: base + 1.75 * nbiRfInv * mLL, mDC, mDW, mLL, nbiRfInv };
}

export function deteriorationData(bridges: Bridge[], target: Bridge, fit = fitMarkov(bridges)): DeteriorationLabData {
  const r = ratingInputs(target);
  const round = (v: number) => +v.toFixed(2);
  return {
    bridgeId: target.id,
    yearBuilt: target.built,
    span: target.span,
    stateLabels: STATE4,
    matrix: fit.matrix.map((row) => row.map((v) => +v.toFixed(5))),
    startState: state4(target.lowest),
    nTransitions: fit.nTransitions,
    bootstrapCi: fit.ci90,
    rating: { phiMnUncal: round(r.phiMnUncal), phiMnCal: round(r.phiMnCal), mDC: round(r.mDC), mDW: round(r.mDW), mLL: round(r.mLL), nbiRfInv: +r.nbiRfInv.toFixed(3) },
    capacityFactors: { good: 1.0, fair: 0.85, poor: 0.65 }, // ASSUMED, same as backend stage 4
  };
}

/** Default case-study bridge: the median-age bridge among the most common condition, so the pick depends on the data. */
export function defaultTarget(bridges: Bridge[]): Bridge {
  const cur = latest(bridges).filter((b) => Number.isFinite(b.span) && b.span > 0);
  const byAge = [...cur].sort((a, b) => a.age - b.age);
  return byAge[Math.floor(byAge.length / 2)] ?? bridges[0];
}

// ================================================================ 2. MONITORING (tracked modal frequencies)
export interface MonitoringSeries { t: number[]; labels: string[]; modes: { name: string; f: number[] }[]; temp: number[] | null; tempName: string | null; event: string[] | null }

export function toMonitoring(tb: Table): MonitoringSeries {
  const iT = tb.header.findIndex((h) => /time|date/i.test(h));
  const t = tb.rows.map((r, i) => (iT >= 0 ? Date.parse(r[iT]) || i : i));
  const modes = tb.header.map((h, i) => ({ h, i })).filter(({ h }) => FREQ_RE.test(h)).map(({ h, i }) => ({ name: h, f: tb.rows.map((r) => num(r[i])) }));
  const iTemp = [col(tb, "temperature_C"), tb.header.findIndex((h) => /temp.*air|air.*temp/i.test(h)), tb.header.findIndex((h) => /temp/i.test(h))].find((i) => i >= 0) ?? -1;
  const iEv = tb.header.findIndex((h) => /event|window|phase|label/i.test(h));
  return {
    t, labels: tb.rows.map((r) => (iT >= 0 ? r[iT] : "")), modes,
    temp: iTemp >= 0 ? tb.rows.map((r) => num(r[iTemp])) : null, tempName: iTemp >= 0 ? tb.header[iTemp] : null,
    event: iEv >= 0 ? tb.rows.map((r) => r[iEv]) : null,
  };
}

export interface ModeAnalysis {
  mode: string; coverage: number; nTrain: number; slopePctPerC: number | null; r2: number | null;
  idx: number[]; f: number[]; predicted: number[]; residualZ: number[]; cpScore: number[];
  alarms: number[]; firstAlarm: number | null; shiftPct: number | null;
}

/** Modes ranked by how many valid samples they have. */
export function rankModes(s: MonitoringSeries) {
  return s.modes.map((m) => ({ name: m.name, coverage: m.f.filter(Number.isFinite).length / Math.max(1, m.f.length), meanHz: median(m.f.filter(Number.isFinite)) }))
    .filter((m) => m.coverage > 0.05).sort((a, b) => b.coverage - a.coverage);
}

/**
 * Temperature-compensated change detection on one tracked mode:
 *  1. fit f = a + b·T on the first `trainFrac` of valid samples (healthy reference),
 *  2. standardise the residual with the training spread,
 *  3. run BOCD on the residual; an alarm is a changepoint score above `threshold` after training.
 */
export function analyseMode(s: MonitoringSeries, modeName: string, trainFrac = 0.25, threshold = 0.5, hazard = 250): ModeAnalysis {
  const m = s.modes.find((x) => x.name === modeName) ?? s.modes[0];
  const idx = m.f.map((v, i) => (Number.isFinite(v) && (!s.temp || Number.isFinite(s.temp[i])) ? i : -1)).filter((i) => i >= 0);
  const f = idx.map((i) => m.f[i]), T = s.temp ? idx.map((i) => s.temp![i]) : null;
  // training = the reference window the dataset itself declares (first event label), else the first trainFrac
  let nTrain = Math.max(10, Math.floor(idx.length * trainFrac));
  if (s.event && s.event[idx[0]]) {
    const first = s.event[idx[0]], k = idx.findIndex((i) => s.event![i] !== first);
    if (k > 10) nTrain = k;
  }
  // design matrix [1, T, max(0, -T)]: the hinge captures freezing-induced stiffening when the reference has frost
  const hinge = T != null && T.slice(0, nTrain).filter((v) => v < 0).length >= 0.05 * nTrain;
  const X = f.map((_, i) => (T ? (hinge ? [1, T[i], Math.max(0, -T[i])] : [1, T[i]]) : [1]));
  const beta = leastSquares(X.slice(0, nTrain), f.slice(0, nTrain));
  const predicted = X.map((row) => row.reduce((acc, v, j) => acc + v * beta[j], 0));
  const res = f.map((y, i) => y - predicted[i]);
  const ff = f.slice(0, nTrain), mf = mean(ff);
  const sst = ff.reduce((a, y) => a + (y - mf) ** 2, 0), ssr = res.slice(0, nTrain).reduce((a, r) => a + r * r, 0);
  const r2 = T && sst > 0 ? 1 - ssr / sst : null;
  const s0 = sd(res.slice(0, nTrain)) || 1e-9;
  const residualZ = res.map((r) => r / s0);
  const { cpScore } = bocd(residualZ, hazard);
  const alarms = cpScore.map((c, i) => (i >= nTrain && c > threshold ? i : -1)).filter((i) => i >= 0);
  const firstAlarm = alarms[0] ?? null;
  const shiftPct = firstAlarm != null ? (100 * (median(res.slice(firstAlarm)) - median(res.slice(0, nTrain)))) / mf : null;
  return { mode: m.name, coverage: idx.length / m.f.length, nTrain, slopePctPerC: T ? (100 * beta[1]) / mf : null, r2, idx, f, predicted, residualZ, cpScore, alarms, firstAlarm, shiftPct };
}

/** Ordinary least squares via normal equations (tiny design matrices only). */
function leastSquares(X: number[][], y: number[]): number[] {
  const p = X[0].length;
  const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? 1e-9 : 0)));
  const b = Array.from({ length: p }, (_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0));
  for (let c = 0; c < p; c++) {
    for (let r = c + 1; r < p; r++) { const q = A[r][c] / A[c][c]; for (let k = c; k < p; k++) A[r][k] -= q * A[c][k]; b[r] -= q * b[c]; }
  }
  const x = new Array(p).fill(0);
  for (let r = p - 1; r >= 0; r--) { let v = b[r]; for (let k = r + 1; k < p; k++) v -= A[r][k] * x[k]; x[r] = v / A[r][r]; }
  return x;
}

// ================================================================ 3. ACCELERATION (raw channels)
export interface AccelSeries { fs: number; channels: { name: string; x: number[] }[] }

export function toAcceleration(tb: Table): AccelSeries {
  const iT = tb.header.findIndex((h) => /^t$|time|sec/i.test(h));
  const tcol = iT >= 0 ? tb.rows.map((r) => num(r[iT])).filter(Number.isFinite) : [];
  const dts = tcol.slice(1, 2001).map((v, i) => v - tcol[i]).filter((d) => d > 0);
  const dt = dts.length ? median(dts) : NaN;
  // time column may be seconds or milliseconds; assume seconds unless the step looks like ms of a >= 20 Hz logger
  const fs = Number.isFinite(dt) ? (dt >= 1 && dt <= 50 ? 1000 / dt : 1 / dt) : 100;
  const channels = tb.header.map((h, i) => ({ h, i })).filter(({ i }) => i !== iT)
    .map(({ h, i }) => ({ name: h, x: tb.rows.map((r) => num(r[i])) }))
    .filter((c) => c.x.filter(Number.isFinite).length > c.x.length * 0.9)
    .map((c) => ({ name: c.name, x: c.x.map((v) => (Number.isFinite(v) ? v : 0)) }));
  return { fs, channels };
}

export interface ChannelAnalysis {
  name: string; rms: number; peak: number; crest: number; kurtosis: number;
  psd: { f: number; p: number }[]; modesHz: number[];
  tau: number; cloud: number[][]; h0Entropy: number; h0MaxLife: number;
  rmsWindows: number[]; cpScore: number[];
}

export function analyseChannel(s: AccelSeries, name: string): ChannelAnalysis {
  const c = s.channels.find((x) => x.name === name) ?? s.channels[0];
  const m = mean(c.x), x = c.x.map((v) => v - m);
  const rms = Math.sqrt(mean(x.map((v) => v * v))), peak = Math.max(...x.map(Math.abs));
  const kurtosis = mean(x.map((v) => v ** 4)) / Math.max(1e-30, rms ** 4);
  let seg = 256; while (seg * 8 <= x.length && seg < 8192) seg *= 2;
  const { df, psd } = welchPSD(x, seg, s.fs);
  const fmax = s.fs / 2;
  const spec = Array.from(psd, (p, k) => ({ f: k * df, p })).filter((d) => d.f > 0.2 && d.f <= fmax);
  // modes: local maxima at least 1 Hz apart, strongest first
  const peaks = spec.filter((d, i) => i > 0 && i < spec.length - 1 && d.p > spec[i - 1].p && d.p >= spec[i + 1].p).sort((a, b) => b.p - a.p);
  const modesHz: number[] = [];
  for (const p of peaks) { if (modesHz.every((f) => Math.abs(f - p.f) > Math.max(1, 3 * df))) modesHz.push(+peakFrequency(psd, df, p.f - df, p.f + df).toFixed(2)); if (modesHz.length === 4) break; }
  // topology on a short standardised excerpt around the strongest response
  const w = Math.min(x.length, 2000);
  let start = 0, best = -1;
  for (let i = 0; i + w <= x.length; i += Math.max(1, Math.floor(w / 2))) { const e = x.slice(i, i + w).reduce((sum, v) => sum + v * v, 0); if (e > best) { best = e; start = i; } }
  const ex = standardize(x.slice(start, start + w));
  const tau = chooseTau(ex, 60);
  const cloudAll = takensEmbed(ex, tau, 3);
  const step = Math.max(1, Math.floor(cloudAll.length / 300));
  const cloud = cloudAll.filter((_, i) => i % step === 0).slice(0, 300);
  const deaths = h0Deaths(cloud);
  const win = Math.max(8, Math.floor(s.fs)); // 1-second RMS windows
  const rmsWindows: number[] = [];
  for (let i = 0; i + win <= x.length; i += win) rmsWindows.push(Math.sqrt(mean(x.slice(i, i + win).map((v) => v * v))));
  const lr = rmsWindows.map((v) => Math.log(v + 1e-12)), lm = mean(lr.slice(0, Math.max(5, Math.floor(lr.length / 4)))), ls = sd(lr.slice(0, Math.max(5, Math.floor(lr.length / 4)))) || 1;
  const { cpScore } = bocd(lr.map((v) => (v - lm) / ls), 50);
  const stride = Math.max(1, Math.floor(spec.length / 400));
  return {
    name: c.name, rms, peak, crest: peak / Math.max(1e-30, rms), kurtosis,
    psd: spec.filter((_, i) => i % stride === 0), modesHz, tau, cloud,
    h0Entropy: persistenceEntropy(deaths), h0MaxLife: Math.max(0, ...deaths),
    rmsWindows, cpScore,
  };
}
