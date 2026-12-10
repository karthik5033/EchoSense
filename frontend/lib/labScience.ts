// Numerical core of the /lab route: everything here runs in the browser, no backend calls.
//   1. Finite-element Euler-Bernoulli girder (Hermite elements) with localised stiffness loss:
//      modal frequencies, mode shapes, curvature damage index (Pandey et al., 1991), static
//      deflection under a moving HS20-like truck.
//   2. Spectral system identification: radix-2 FFT, Welch PSD, peak picking with parabolic
//      interpolation.
//   3. Vietoris-Rips persistent homology in H0 and H1 by boundary-matrix reduction over Z2.
//   4. Bayesian online changepoint detection (Adams & MacKay, 2007) with a Normal-Gamma prior.
//   5. Year-long monitoring simulation with temperature compensation, which feeds BOCD.
//   6. Absorbing Markov chain deterioration and AASHTO LRFR load rating.
import { modulusFactor, persistenceEntropy, h0Deaths, simulateAcceleration, standardize, takensEmbed, chooseTau, SAMPLE_RATE } from "@/lib/beamDemo";

export const F1_REF_HZ = 2.54;
export const REF_SPAN_M = 30;

/**
 * ASSUMED first bending frequency for a simply-supported highway girder of span L, scaled from the 30 m
 * testbed (2.54 Hz) with the empirical f1 ∝ L^-0.9 trend of measured highway bridges (deeper sections on
 * longer spans keep f1 from falling as fast as the uniform-beam L^-2). Clamped to 4–150 m.
 */
export function f1ForSpan(spanM: number): number {
  const L = Math.min(150, Math.max(4, spanM));
  return F1_REF_HZ * (REF_SPAN_M / L) ** 0.9;
}

// ---------------------------------------------------------------- dense linear algebra
type Mat = Float64Array[];
const zeros = (n: number): Mat => Array.from({ length: n }, () => new Float64Array(n));

function cholesky(A: Mat): Mat {
  const n = A.length;
  const L = zeros(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (s <= 0) throw new Error("matrix not positive definite");
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  }
  return L;
}

function cholSolve(L: Mat, b: Float64Array): Float64Array {
  const n = L.length;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

/** Cyclic Jacobi eigen-decomposition of a symmetric matrix: returns ascending eigenvalues and column eigenvectors. */
function jacobiEigen(Ain: Mat): { values: number[]; vectors: Mat } {
  const n = Ain.length;
  const A = Ain.map((r) => Float64Array.from(r));
  const V = zeros(n);
  for (let i = 0; i < n; i++) V[i][i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p], akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k], aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p], vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[a][a] - A[b][b]);
  const vectors = zeros(n);
  order.forEach((col, j) => { for (let i = 0; i < n; i++) vectors[i][j] = V[i][col]; });
  return { values: order.map((i) => A[i][i]), vectors };
}

// ---------------------------------------------------------------- 1. FE girder
export const N_ELEM = 30;

export interface DamageSpec {
  /** centre of the damaged zone as a fraction of the span (0..1) */
  location: number;
  /** stiffness (EI) loss inside the zone, 0..0.9 */
  severity: number;
  /** zone width as a fraction of the span */
  width: number;
}

export function elementStiffnessFactors(d: DamageSpec | null): number[] {
  return Array.from({ length: N_ELEM }, (_, e) => {
    if (!d || d.severity <= 0) return 1;
    const xc = (e + 0.5) / N_ELEM;
    return Math.abs(xc - d.location) <= d.width / 2 ? 1 - d.severity : 1;
  });
}

/** Assemble K and M on a unit span (EI = m = L = 1), simply supported (v = 0 at both ends). */
function assemble(factors: number[]) {
  const h = 1 / N_ELEM;
  const nd = 2 * (N_ELEM + 1);
  const K = zeros(nd), M = zeros(nd);
  const ke = [[12, 6 * h, -12, 6 * h], [6 * h, 4 * h * h, -6 * h, 2 * h * h], [-12, -6 * h, 12, -6 * h], [6 * h, 2 * h * h, -6 * h, 4 * h * h]];
  const me = [[156, 22 * h, 54, -13 * h], [22 * h, 4 * h * h, 13 * h, -3 * h * h], [54, 13 * h, 156, -22 * h], [-13 * h, -3 * h * h, -22 * h, 4 * h * h]];
  for (let e = 0; e < N_ELEM; e++) {
    const dofs = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
    const kf = factors[e] / h ** 3, mf = h / 420;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
      K[dofs[a]][dofs[b]] += kf * ke[a][b];
      M[dofs[a]][dofs[b]] += mf * me[a][b];
    }
  }
  const free = Array.from({ length: nd }, (_, i) => i).filter((i) => i !== 0 && i !== 2 * N_ELEM);
  const pick = (A: Mat) => free.map((i) => Float64Array.from(free.map((j) => A[i][j])));
  return { K: pick(K), M: pick(M), free, nd };
}

export interface ModalResult {
  /** frequencies in Hz for the girder (healthy f1 = f1Hz at 20 °C) at the given temperature */
  freqs: number[];
  /** mode shapes: displacement at the N_ELEM+1 nodes, max |v| = 1 */
  shapes: number[][];
  /** element-average curvature (d2v/dx2) for the N_ELEM elements, same scaling as shapes */
  curvatures: number[][];
}

export function solveModes(factors: number[], tempC = 20, nModes = 4, f1Hz = F1_REF_HZ): ModalResult {
  const { K, M, free, nd } = assemble(factors);
  const L = cholesky(M);
  const n = K.length;
  // A = L^-1 K L^-T, column by column
  const Linv = zeros(n);
  for (let j = 0; j < n; j++) {
    const e = new Float64Array(n); e[j] = 1;
    // forward substitution only
    for (let i = 0; i < n; i++) {
      let s = e[i];
      for (let k = 0; k < i; k++) s -= L[i][k] * Linv[k][j];
      Linv[i][j] = s / L[i][i];
    }
  }
  const T = zeros(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += Linv[i][k] * K[k][j];
    T[i][j] = s;
  }
  const A = zeros(n);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += T[i][k] * Linv[j][k];
    A[i][j] = A[j][i] = s;
  }
  const { values, vectors } = jacobiEigen(A);
  const scale = (f1Hz * Math.sqrt(modulusFactor(tempC))) / (Math.PI * Math.PI); // healthy omega1 = pi^2 on the unit beam
  const freqs: number[] = [], shapes: number[][] = [], curvatures: number[][] = [];
  const h = 1 / N_ELEM;
  for (let m = 0; m < nModes; m++) {
    freqs.push(Math.sqrt(values[m]) * scale);
    // phi = L^-T y
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) y[i] = vectors[i][m];
    const phi = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = y[i];
      for (let k = i + 1; k < n; k++) s -= L[k][i] * phi[k];
      phi[i] = s / L[i][i];
    }
    const full = new Float64Array(nd);
    free.forEach((dof, i) => { full[dof] = phi[i]; });
    const v = Array.from({ length: N_ELEM + 1 }, (_, i) => full[2 * i]);
    const th = Array.from({ length: N_ELEM + 1 }, (_, i) => full[2 * i + 1]);
    let peak = 0;
    v.forEach((x) => { if (Math.abs(x) > Math.abs(peak)) peak = x; });
    // sign convention: positive slope at the left support, so healthy and damaged shapes line up
    const sgn = Math.sign(th[0]) || 1;
    const norm = sgn / (Math.abs(peak) || 1);
    shapes.push(v.map((x) => x * norm));
    // element-average curvature (theta_{e+1} - theta_e) / h is exact for cubic Hermite elements and
    // keeps a stiffness jump inside one element instead of smearing it over neighbouring nodes
    curvatures.push(Array.from({ length: N_ELEM }, (_, e) => ((th[e + 1] - th[e]) / h) * norm));
  }
  return { freqs, shapes, curvatures };
}

/**
 * Curvature mode-shape damage index (Pandey, Biswas & Samman 1991), per element: sum over modes of
 * |alpha_m k_d - k_h|, where alpha_m least-squares scales the damaged displacement shape onto the healthy one.
 * Normalised to max 1.
 */
export function curvatureDamageIndex(healthy: ModalResult, damaged: ModalResult): number[] {
  const alphas = healthy.shapes.map((h, m) => {
    const d = damaged.shapes[m];
    const dd = d.reduce((s, v) => s + v * v, 0) || 1;
    return h.reduce((s, v, i) => s + v * d[i], 0) / dd;
  });
  const idx = healthy.curvatures[0].map((_, e) =>
    healthy.curvatures.reduce((s, kh, m) => s + Math.abs(alphas[m] * damaged.curvatures[m][e] - kh[e]) / (Math.max(...kh.map(Math.abs)) || 1), 0),
  );
  const mx = Math.max(...idx) || 1;
  return idx.map((v) => v / mx);
}

/** Static deflection shape (nodes) under point loads {x in 0..1, P}, unit beam, normalised by healthy midspan deflection under unit midspan load. */
export function staticDeflection(factors: number[], loads: { x: number; p: number }[]): number[] {
  const { K, free, nd } = assemble(factors);
  const f = new Float64Array(nd);
  for (const { x, p } of loads) {
    if (x < 0 || x > 1) continue;
    // consistent nodal loads for a point load inside an element (Hermite shape functions)
    const e = Math.min(N_ELEM - 1, Math.floor(x * N_ELEM));
    const h = 1 / N_ELEM;
    const s = (x - e * h) / h;
    const N1 = 1 - 3 * s * s + 2 * s ** 3, N2 = h * (s - 2 * s * s + s ** 3), N3 = 3 * s * s - 2 * s ** 3, N4 = h * (-s * s + s ** 3);
    f[2 * e] += p * N1; f[2 * e + 1] += p * N2; f[2 * e + 2] += p * N3; f[2 * e + 3] += p * N4;
  }
  const u = cholSolve(cholesky(K), Float64Array.from(free.map((d) => f[d])));
  const full = new Float64Array(nd);
  free.forEach((d, i) => { full[d] = u[i]; });
  const ref = 1 / 48; // PL^3/48EI for P = L = EI = 1
  return Array.from({ length: N_ELEM + 1 }, (_, i) => full[2 * i] / ref);
}

// ---------------------------------------------------------------- 2. spectral identification
export function fftInPlace(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

/** Welch PSD with Hann windows and 50% overlap. Returns {df, psd} for bins 0..seg/2. */
export function welchPSD(x: number[], seg = 2048, fs = SAMPLE_RATE) {
  const hop = seg / 2;
  const win = Float64Array.from({ length: seg }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (seg - 1)));
  const psd = new Float64Array(seg / 2 + 1);
  let count = 0;
  for (let start = 0; start + seg <= x.length; start += hop) {
    const re = new Float64Array(seg), im = new Float64Array(seg);
    for (let i = 0; i < seg; i++) re[i] = x[start + i] * win[i];
    fftInPlace(re, im);
    for (let k = 0; k <= seg / 2; k++) psd[k] += re[k] * re[k] + im[k] * im[k];
    count++;
  }
  for (let k = 0; k < psd.length; k++) psd[k] /= Math.max(1, count);
  return { df: fs / seg, psd };
}

/** Peak frequency in [lo, hi] Hz with parabolic (log-power) interpolation between bins. */
export function peakFrequency(psd: Float64Array, df: number, lo: number, hi: number): number {
  const a = Math.max(1, Math.ceil(lo / df)), b = Math.min(psd.length - 2, Math.floor(hi / df));
  let k = a;
  for (let i = a; i <= b; i++) if (psd[i] > psd[k]) k = i;
  const y0 = Math.log(psd[k - 1] + 1e-30), y1 = Math.log(psd[k] + 1e-30), y2 = Math.log(psd[k + 1] + 1e-30);
  const denom = y0 - 2 * y1 + y2;
  const delta = denom === 0 ? 0 : (0.5 * (y0 - y2)) / denom;
  return (k + Math.max(-0.5, Math.min(0.5, delta))) * df;
}

// ---------------------------------------------------------------- 3. persistent homology
export interface PersistencePair { birth: number; death: number; dim: 0 | 1 }

/**
 * Vietoris-Rips persistence (H0 and H1) by standard column reduction over Z2.
 * shortcut: O(n^3) triangles, keep n <= ~70 and cap the filtration at maxR; use Ripser for real data.
 * H1 classes still alive at maxR are reported with death = maxR.
 */
export function ripsPersistence(points: number[][], maxR: number): PersistencePair[] {
  const n = points.length;
  const dist = (i: number, j: number) => Math.hypot(...points[i].map((v, k) => v - points[j][k]));
  const edges: { a: number; b: number; r: number }[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const r = dist(i, j);
    if (r <= maxR) edges.push({ a: i, b: j, r });
  }
  edges.sort((x, y) => x.r - y.r);
  const edgeIndex = new Map<number, number>();
  edges.forEach((e, idx) => edgeIndex.set(e.a * n + e.b, idx));
  const eid = (i: number, j: number) => edgeIndex.get(Math.min(i, j) * n + Math.max(i, j));

  const pairs: PersistencePair[] = [];
  // H0 via union-find (equivalent to reducing the edge columns)
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const negativeEdge = new Uint8Array(edges.length);
  edges.forEach((e, idx) => {
    const ra = find(e.a), rb = find(e.b);
    if (ra !== rb) { parent[ra] = rb; negativeEdge[idx] = 1; pairs.push({ birth: 0, death: e.r, dim: 0 }); }
  });

  // H1: reduce the triangle boundary columns; pivot = largest edge index
  const tris: { r: number; col: number[] }[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const ij = eid(i, j); if (ij === undefined) continue;
    for (let k = j + 1; k < n; k++) {
      const ik = eid(i, k), jk = eid(j, k);
      if (ik === undefined || jk === undefined) continue;
      const col = [ij, ik, jk].sort((x, y) => x - y);
      tris.push({ r: Math.max(edges[ij].r, edges[ik].r, edges[jk].r), col });
    }
  }
  tris.sort((x, y) => x.r - y.r || x.col[2] - y.col[2]);
  const pivotOwner = new Map<number, number[]>(); // pivot edge -> reduced column
  const pairedEdge = new Uint8Array(edges.length);
  for (const t of tris) {
    let col = t.col;
    while (col.length) {
      const low = col[col.length - 1];
      const other = pivotOwner.get(low);
      if (!other) break;
      col = xorSorted(col, other);
    }
    if (col.length) {
      const low = col[col.length - 1];
      pivotOwner.set(low, col);
      pairedEdge[low] = 1;
      if (t.r > edges[low].r + 1e-12) pairs.push({ birth: edges[low].r, death: t.r, dim: 1 });
    }
  }
  edges.forEach((e, idx) => {
    if (!negativeEdge[idx] && !pairedEdge[idx] && maxR - e.r > 1e-12) pairs.push({ birth: e.r, death: maxR, dim: 1 });
  });
  return pairs;
}

function xorSorted(a: number[], b: number[]): number[] {
  const out: number[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (j >= b.length || (i < a.length && a[i] < b[j])) out.push(a[i++]);
    else if (i >= a.length || b[j] < a[i]) out.push(b[j++]);
    else { i++; j++; }
  }
  return out;
}

/** Farthest-point subsample: keeps the shape of a point cloud with few points (for the O(n^3) H1). */
export function farthestPointSample(points: number[][], k: number): number[][] {
  if (points.length <= k) return points;
  const chosen = [0];
  const d = points.map((p) => Math.hypot(...p.map((v, i) => v - points[0][i])));
  while (chosen.length < k) {
    let far = 0;
    for (let i = 1; i < d.length; i++) if (d[i] > d[far]) far = i;
    chosen.push(far);
    points.forEach((p, i) => { d[i] = Math.min(d[i], Math.hypot(...p.map((v, j) => v - points[far][j]))); });
  }
  return chosen.map((i) => points[i]);
}

// ---------------------------------------------------------------- 4. BOCD
export interface BocdResult {
  /** P(run length <= recentWindow) at each step: the changepoint score */
  cpScore: number[];
  /** MAP run length at each step */
  mapRun: number[];
  /** run-length posterior, rows = time, columns = run length (truncated at maxRun) */
  posterior: Float32Array[];
}

/** Adams & MacKay (2007) BOCD, Gaussian data with unknown mean and variance (Normal-Gamma prior), constant hazard. */
export function bocd(x: number[], hazardLambda = 250, recentWindow = 7, maxRun = 400): BocdResult {
  const H = 1 / hazardLambda;
  const mu0 = 0, kappa0 = 1, alpha0 = 1, beta0 = 1;
  let R = new Float64Array([1]);
  let mu = [mu0], kappa = [kappa0], alpha = [alpha0], beta = [beta0];
  const cpScore: number[] = [], mapRun: number[] = [], posterior: Float32Array[] = [];
  for (const xt of x) {
    const n = R.length;
    const pred = new Float64Array(n);
    for (let r = 0; r < n; r++) {
      const nu = 2 * alpha[r];
      const scale2 = (beta[r] * (kappa[r] + 1)) / (alpha[r] * kappa[r]);
      const z = (xt - mu[r]) ** 2 / (nu * scale2);
      pred[r] = Math.exp(lgamma((nu + 1) / 2) - lgamma(nu / 2) - 0.5 * Math.log(nu * Math.PI * scale2) - ((nu + 1) / 2) * Math.log1p(z));
    }
    const len = Math.min(n + 1, maxRun);
    const next = new Float64Array(len);
    let cp = 0;
    for (let r = 0; r < n; r++) {
      const g = R[r] * pred[r];
      cp += g * H;
      if (r + 1 < len) next[r + 1] += g * (1 - H);
      else next[len - 1] += g * (1 - H); // fold the tail into the last bin
    }
    next[0] = cp;
    const total = next.reduce((s, v) => s + v, 0) || 1e-300;
    for (let r = 0; r < len; r++) next[r] /= total;
    // posterior parameter update, shifted by one run length
    const nmu = [mu0], nk = [kappa0], na = [alpha0], nb = [beta0];
    for (let r = 0; r < len - 1; r++) {
      const src = Math.min(r, n - 1);
      nmu.push((kappa[src] * mu[src] + xt) / (kappa[src] + 1));
      nk.push(kappa[src] + 1);
      na.push(alpha[src] + 0.5);
      nb.push(beta[src] + (kappa[src] * (xt - mu[src]) ** 2) / (2 * (kappa[src] + 1)));
    }
    R = next; mu = nmu; kappa = nk; alpha = na; beta = nb;
    let s = 0, best = 0;
    for (let r = 0; r < len; r++) { if (r <= recentWindow) s += R[r]; if (R[r] > R[best]) best = r; }
    cpScore.push(s); mapRun.push(best); posterior.push(Float32Array.from(R));
  }
  return { cpScore, mapRun, posterior };
}

function lgamma(z: number): number {
  // Lanczos approximation (g = 7)
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lgamma(1 - z);
  z -= 1;
  let a = c[0];
  const t = z + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (z + i);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

// ---------------------------------------------------------------- 5. year-long monitoring
export interface MonitorConfig {
  days: number;
  onsetDay: number | null;
  severity: number; // EI loss in the zone at full development
  location: number;
  progressive: boolean; // ramp over 60 days instead of a step
  trainDays: number;
  seed: number;
  /** BOCD expected run length between changes, days (default 250) */
  hazard?: number;
  /** average 3 days before BOCD (default false) */
  smooth?: boolean;
}

export interface MonitorDay {
  day: number;
  temp: number;
  trueDamage: number;
  f1: number; // identified from the simulated record
  f1Pred: number; // temperature model prediction
  zRaw: number; // f1 standardised on the training period, no compensation
  zComp: number; // temperature-compensated residual, standardised
  entropy: number; // H0 persistence entropy of the Takens cloud
  zTopo: number;
}

export interface MonitorResult {
  days: MonitorDay[];
  waterfall: { df: number; bins: number; rows: Float32Array[] }; // log PSD, 0..maxHz
  bocdComp: BocdResult;
  bocdRaw: BocdResult;
  bocdTopo: BocdResult;
  alarms: { comp: Alarm; raw: Alarm; topo: Alarm };
  tempModel: { a: number; b: number; c: number; r2: number };
}

export interface Alarm { firstAfterOnset: number | null; delay: number | null; falseAlarmEpisodes: number; alarmDays: number[] }

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());

/** Least squares for f = a + b T + c max(0, -T): linear softening plus freeze stiffening. */
function fitTempModel(T: number[], f: number[]) {
  const X = T.map((t) => [1, t, Math.max(0, -t)]);
  const XtX = [0, 1, 2].map((i) => [0, 1, 2].map((j) => X.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? 1e-9 : 0)));
  const Xty = [0, 1, 2].map((i) => X.reduce((s, r, k) => s + r[i] * f[k], 0));
  const L = cholesky(XtX.map((r) => Float64Array.from(r)));
  const [a, b, c] = Array.from(cholSolve(L, Float64Array.from(Xty)));
  const mean = f.reduce((s, v) => s + v, 0) / f.length;
  const ssr = f.reduce((s, v, k) => s + (v - (a + b * T[k] + c * Math.max(0, -T[k]))) ** 2, 0);
  const sst = f.reduce((s, v) => s + (v - mean) ** 2, 0) || 1;
  return { a, b, c, r2: 1 - ssr / sst };
}

function alarmsFrom(score: number[], onset: number | null, trainDays: number, thr = 0.5): Alarm {
  const alarmDays: number[] = [];
  let falseAlarmEpisodes = 0, firstAfterOnset: number | null = null, prev = false;
  score.forEach((s, d) => {
    const on = d >= trainDays && s > thr;
    if (on) alarmDays.push(d);
    if (on && !prev) {
      if (onset === null || d < onset) falseAlarmEpisodes++;
      else if (firstAfterOnset === null) firstAfterOnset = d;
    }
    if (on && onset !== null && d >= onset && firstAfterOnset === null) firstAfterOnset = d;
    prev = on;
  });
  return { firstAfterOnset, delay: firstAfterOnset !== null && onset !== null ? firstAfterOnset - onset : null, falseAlarmEpisodes, alarmDays };
}

export function simulateMonitoring(cfg: MonitorConfig): MonitorResult {
  const rand = mulberry32(cfg.seed);
  // mode-1 frequency ratio vs zone severity, from the FE model (healthy at 20 C as reference)
  const healthyF1 = solveModes(elementStiffnessFactors(null), 20, 1).freqs[0];
  const grid = Array.from({ length: 11 }, (_, i) => (cfg.severity * i) / 10);
  const ratio = grid.map((s) => solveModes(elementStiffnessFactors({ location: cfg.location, severity: s, width: 0.1 }), 20, 1).freqs[0] / healthyF1);
  const ratioAt = (s: number) => {
    if (cfg.severity <= 0) return 1;
    const u = Math.min(10, Math.max(0, (s / cfg.severity) * 10));
    const i = Math.min(9, Math.floor(u));
    return ratio[i] + (ratio[i + 1] - ratio[i]) * (u - i);
  };

  const seconds = 60; // 60 s records with 2048-point Welch segments: f1 identification sd ~0.018 Hz (0.030 at 30 s)
  const maxHz = 12;
  const days: MonitorDay[] = [];
  const rows: Float32Array[] = [];
  let df = 0, bins = 0;
  for (let d = 0; d < cfg.days; d++) {
    const temp = 10 + 13 * Math.sin((2 * Math.PI * (d - 110)) / 365) + 3 * gauss(rand);
    let dmg = 0;
    if (cfg.onsetDay !== null && d >= cfg.onsetDay) dmg = cfg.progressive ? cfg.severity * Math.min(1, (d - cfg.onsetDay) / 60) : cfg.severity;
    // shortcut: the beam simulator scales all modes by one factor, so the FE mode-1 ratio is mapped to an equivalent uniform loss
    const r = ratioAt(dmg);
    const sig = simulateAcceleration(1 - r * r, temp, seconds, cfg.seed * 1000 + d, 20);
    const { df: dfi, psd } = welchPSD(sig, 2048);
    df = dfi; bins = Math.floor(maxHz / df);
    rows.push(Float32Array.from({ length: bins }, (_, k) => Math.log10(psd[k] + 1e-12)));
    const f1 = peakFrequency(psd, df, 1.4, 4.2);
    const z = standardize(sig.slice(SAMPLE_RATE * 5, SAMPLE_RATE * 9));
    const cloud = takensEmbed(z, chooseTau(z)).filter((_, i) => i % 4 === 0);
    const entropy = persistenceEntropy(h0Deaths(cloud));
    days.push({ day: d, temp, trueDamage: dmg, f1, f1Pred: 0, zRaw: 0, zComp: 0, entropy, zTopo: 0 });
  }

  const train = days.slice(0, cfg.trainDays);
  const model = fitTempModel(train.map((x) => x.temp), train.map((x) => x.f1));
  const pred = (t: number) => model.a + model.b * t + model.c * Math.max(0, -t);
  const stats = (v: number[]) => { const m = v.reduce((s, x) => s + x, 0) / v.length; return { m, s: Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) || 1 }; };
  const raw = stats(train.map((x) => x.f1));
  const res = stats(train.map((x) => x.f1 - pred(x.temp)));
  const topo = stats(train.map((x) => x.entropy));
  for (const x of days) {
    x.f1Pred = pred(x.temp);
    x.zRaw = (x.f1 - raw.m) / raw.s;
    x.zComp = (x.f1 - x.f1Pred - res.m) / res.s;
    x.zTopo = (x.entropy - topo.m) / topo.s;
  }
  // optional 3-day trailing mean before BOCD: less identification noise, but autocorrelated input breaks BOCD's iid assumption
  const smooth3 = (v: number[]) => !cfg.smooth ? v : v.map((_, i) => { const w = v.slice(Math.max(0, i - 2), i + 1); return (w.reduce((a, b) => a + b, 0) / w.length) * Math.sqrt(w.length); });
  const lam = cfg.hazard ?? 250;
  const bocdComp = bocd(smooth3(days.map((x) => x.zComp)), lam);
  const bocdRaw = bocd(smooth3(days.map((x) => x.zRaw)), lam);
  const bocdTopo = bocd(smooth3(days.map((x) => x.zTopo)), lam);
  return {
    days,
    waterfall: { df, bins, rows },
    bocdComp, bocdRaw, bocdTopo,
    alarms: {
      comp: alarmsFrom(bocdComp.cpScore, cfg.onsetDay, cfg.trainDays),
      raw: alarmsFrom(bocdRaw.cpScore, cfg.onsetDay, cfg.trainDays),
      topo: alarmsFrom(bocdTopo.cpScore, cfg.onsetDay, cfg.trainDays),
    },
    tempModel: model,
  };
}

// ---------------------------------------------------------------- 6. deterioration and rating
/** Scale off-diagonal deterioration by min(3, (1+g)^t) and renormalise the diagonal (the backend's ASSUMED traffic scenario). */
export function scaledMatrix(P: number[][], growth: number, year: number): number[][] {
  const m = Math.min(3, (1 + growth) ** year);
  return P.map((row, i) => {
    const out = row.map((p, j) => (j === i ? 0 : p * m));
    const off = out.reduce((s, v) => s + v, 0);
    if (off >= 1) return out.map((v) => v / off);
    out[i] = 1 - off;
    return out;
  });
}

export function propagate(P: number[][], start: number, years: number, growth = 0): number[][] {
  let dist: number[] = P.map((_, i) => (i === start ? 1 : 0));
  const out = [dist];
  for (let t = 1; t <= years; t++) {
    const Pt = scaledMatrix(P, growth, t);
    dist = dist.map((_, j) => dist.reduce((s, p, i) => s + p * Pt[i][j], 0));
    out.push(dist);
  }
  return out;
}

/** Expected years to absorption in the last state from each transient state: t = (I - Q)^-1 1. */
export function expectedTimeToAbsorb(P: number[][]): number[] {
  const n = P.length - 1;
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0) - P[i][j]));
  // Gaussian elimination (upper-triangular for a deterioration chain, but keep it general)
  const b = new Array(n).fill(1);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/** Monte Carlo first-passage years into the absorbing state (capped at horizon). */
export function simulateFirstPassage(P: number[][], start: number, n: number, horizon: number, growth: number, seed = 3): number[] {
  const rand = mulberry32(seed);
  const last = P.length - 1;
  return Array.from({ length: n }, () => {
    let s = start;
    for (let t = 1; t <= horizon; t++) {
      const row = scaledMatrix(P, growth, t)[s];
      let u = rand(), j = 0;
      while (j < last && u > row[j]) { u -= row[j]; j++; }
      s = j;
      if (s === last) return t;
    }
    return horizon + 1;
  });
}

export interface RatingInputs { phiMn: number; mDC: number; mDW: number; mLL: number }

/** AASHTO LRFR: RF = (phi*Mn*cf - 1.25 M_DC - 1.50 M_DW) / (gamma_LL * M_LL+IM), gamma_LL = 1.75 inventory, 1.35 operating. */
export function ratingFactor(r: RatingInputs, capacityFactor = 1, liveScale = 1) {
  const cap = r.phiMn * capacityFactor - 1.25 * r.mDC - 1.5 * r.mDW;
  return { inventory: cap / (1.75 * r.mLL * liveScale), operating: cap / (1.35 * r.mLL * liveScale) };
}

// ---------------------------------------------------------------- 7. filtering
/** RBJ-cookbook biquad, run forward then backward (zero phase), like scipy's filtfilt. */
function biquad(x: number[], type: "low" | "high", fc: number, fs = SAMPLE_RATE, q = Math.SQRT1_2): number[] {
  const w = (2 * Math.PI * fc) / fs, cw = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  const b = type === "low" ? [(1 - cw) / 2, 1 - cw, (1 - cw) / 2] : [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2];
  const a0 = 1 + alpha, a1 = -2 * cw, a2 = 1 - alpha;
  const run = (v: number[]) => {
    const y = new Array<number>(v.length);
    let x1 = v[0], x2 = v[0], y1 = type === "low" ? v[0] : 0, y2 = y1;
    for (let i = 0; i < v.length; i++) {
      const yi = (b[0] * v[i] + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = v[i]; y2 = y1; y1 = yi; y[i] = yi;
    }
    return y;
  };
  return run(run(x).reverse()).reverse();
}

/** Zero-phase band-pass (2nd-order sections each way), e.g. the backend's modal_low band. */
export function bandpass(x: number[], lo: number, hi: number): number[] {
  return biquad(biquad(x, "low", hi), "high", lo);
}

// ---------------------------------------------------------------- 8. inverse problem from frequencies
/**
 * Frequency-only damage localisation in the spirit of Cawley & Adams (1979). With the bending moment held fixed,
 * a zone loss s raises zone curvature by 1/(1-s), so lambda_d = lambda_h / (1 + U_m q), q = s/(1-s), where U_m is
 * the share of mode m's strain energy in the zone. Hence y_m = d_m/(1-d_m) = U_m q with d_m = 1 - (f_d/f_h)^2:
 * linear in q. For every candidate zone centre fit q by least squares and keep the normalised residual.
 */
export function frequencyLocalisation(healthy: ModalResult, measured: number[], zoneElems = 3) {
  const U = healthy.curvatures.map((k) => { const tot = k.reduce((s, v) => s + v * v, 0) || 1; return k.map((v) => (v * v) / tot); });
  const y = measured.map((f, m) => { const d = 1 - (f / healthy.freqs[m]) ** 2; return d / (1 - d); });
  const yy = y.reduce((s, v) => s + v * v, 0) || 1e-12;
  const half = Math.floor(zoneElems / 2);
  return Array.from({ length: N_ELEM }, (_, e) => {
    const u = U.map((um) => { let s = 0; for (let j = Math.max(0, e - half); j <= Math.min(N_ELEM - 1, e + half); j++) s += um[j]; return s; });
    const uu = u.reduce((s, v) => s + v * v, 0) || 1e-12;
    const q = Math.max(0, y.reduce((s, v, m) => s + v * u[m], 0) / uu);
    const cost = y.reduce((s, v, m) => s + (v - q * u[m]) ** 2, 0) / yy;
    return { x: (e + 0.5) / N_ELEM, cost, severity: q / (1 + q) };
  });
}
