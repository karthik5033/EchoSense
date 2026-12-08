// In-browser port of backend/app/data/beam_simulator.py (simply-supported Euler-Bernoulli beam),
// plus Takens delay embedding and H0 Vietoris-Rips persistence, for the live /demo page.
// shortcut: tau uses the first autocorrelation zero-crossing (backend uses AMI) and only H0 is
// computed (backend uses Ripser H0+H1); fine for a teaching demo, use the API for real numbers.

export const SAMPLE_RATE = 200;
const F1_REF_HZ = 2.54; // 30 m girder, first bending mode at 20 C (config/bridge_config.yaml)
const N_MODES = 4;
const ZETA = 0.02;
const SENSOR_X = 0.37;

/** E(T)/E(20C): linear softening plus freeze stiffening below 0 C, same constants as the backend. */
export function modulusFactor(tempC: number): number {
  return Math.max(0.5, 1 - 0.0025 * (tempC - 20) + 0.012 * Math.max(0, -tempC));
}

export function naturalFrequencies(damage: number, tempC: number): number[] {
  const scale = Math.sqrt(modulusFactor(tempC) * (1 - damage));
  return Array.from({ length: N_MODES }, (_, i) => F1_REF_HZ * (i + 1) ** 2 * scale);
}

/** Deterministic PRNG so the same slider settings always draw the same signal. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
}

/** Acceleration at the sensor: ambient noise + axle pulses through each modal oscillator (bilinear s^2/(s^2+2zws+w^2)). */
export function simulateAcceleration(damage: number, tempC: number, seconds = 10, seed = 7, snrDb = 20): number[] {
  const n = Math.round(SAMPLE_RATE * seconds);
  const dt = 1 / SAMPLE_RATE;
  const rand = mulberry32(seed);
  const force = Array.from({ length: n }, () => gaussian(rand));
  for (let p = 0; p < Math.max(2, Math.floor(seconds / 3)); p++) {
    const start = Math.floor(rand() * (n - SAMPLE_RATE));
    const width = Math.round(0.06 * SAMPLE_RATE);
    const amp = 5 + 5 * rand();
    for (let k = 0; k < width; k++) force[start + k] += amp * Math.sin((Math.PI * k) / (width - 1));
  }

  const out = new Array<number>(n).fill(0);
  naturalFrequencies(damage, tempC).forEach((f, i) => {
    const w = 2 * Math.PI * f;
    const c = 2 / dt;
    const a0 = c * c + 2 * ZETA * w * c + w * w;
    const b = [c * c / a0, (-2 * c * c) / a0, c * c / a0];
    const a1 = (2 * w * w - 2 * c * c) / a0;
    const a2 = (c * c - 2 * ZETA * w * c + w * w) / a0;
    const phiS = Math.sin((i + 1) * Math.PI * SENSOR_X);
    const phiL = Math.sin((i + 1) * Math.PI * 0.43);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let k = 0; k < n; k++) {
      const x0 = phiL * force[k];
      const y0 = b[0] * x0 + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
      out[k] += phiS * y0;
    }
  });

  const ramp = Math.round(0.5 * SAMPLE_RATE);
  for (let k = 0; k < ramp; k++) out[k] *= k / ramp;
  const power = out.reduce((s, v) => s + v * v, 0) / n;
  const noiseStd = Math.sqrt(power / 10 ** (snrDb / 10));
  return out.map((v) => v + noiseStd * gaussian(rand));
}

export function standardize(x: number[]): number[] {
  const mean = x.reduce((s, v) => s + v, 0) / x.length;
  const std = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / x.length) || 1;
  return x.map((v) => (v - mean) / std);
}

/** First zero-crossing of the autocorrelation, a cheap stand-in for the first AMI minimum. */
export function chooseTau(x: number[], maxLag = 60): number {
  for (let lag = 1; lag < maxLag; lag++) {
    let s = 0;
    for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
    if (s <= 0) return lag;
  }
  return maxLag;
}

export function takensEmbed(x: number[], tau: number, dim = 3): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i + (dim - 1) * tau < x.length; i++) {
    pts.push(Array.from({ length: dim }, (_, d) => x[i + d * tau]));
  }
  return pts;
}

/** H0 persistence of the Vietoris-Rips filtration = edge lengths of the Euclidean MST (Prim, O(n^2)). */
export function h0Deaths(points: number[][]): number[] {
  const n = points.length;
  if (n < 2) return [];
  const inTree = new Array<boolean>(n).fill(false);
  const best = new Array<number>(n).fill(Infinity);
  const deaths: number[] = [];
  best[0] = 0;
  for (let it = 0; it < n; it++) {
    let u = -1;
    for (let v = 0; v < n; v++) if (!inTree[v] && (u < 0 || best[v] < best[u])) u = v;
    inTree[u] = true;
    if (it > 0) deaths.push(best[u]);
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      let d = 0;
      for (let k = 0; k < points[u].length; k++) d += (points[u][k] - points[v][k]) ** 2;
      d = Math.sqrt(d);
      if (d < best[v]) best[v] = d;
    }
  }
  return deaths.sort((a, b) => b - a);
}

/** Normalised Shannon entropy of bar lifetimes, as in persistent_homology._compute_persistence_entropy. */
export function persistenceEntropy(lifetimes: number[]): number {
  const total = lifetimes.reduce((s, v) => s + v, 0);
  if (total <= 1e-12) return 0;
  return -lifetimes.reduce((s, v) => (v > 0 ? s + (v / total) * Math.log2(v / total) : s), 0);
}

export interface BeamAnalysis {
  signal: number[];
  frequencies: number[];
  tau: number;
  cloud: number[][];
  deaths: number[];
  entropy: number;
}

export function analyseBeam(damage: number, tempC: number, seed = 7): BeamAnalysis {
  const signal = standardize(simulateAcceleration(damage, tempC, 10, seed));
  const window = signal.slice(SAMPLE_RATE * 2, SAMPLE_RATE * 6);
  const tau = chooseTau(window);
  const cloud = takensEmbed(window, tau).filter((_, i) => i % 3 === 0); // subsample for O(n^2) MST
  const deaths = h0Deaths(cloud);
  return { signal, frequencies: naturalFrequencies(damage, tempC), tau, cloud, deaths, entropy: persistenceEntropy(deaths) };
}
