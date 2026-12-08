import assert from "node:assert";
import { naturalFrequencies, h0Deaths, analyseBeam, modulusFactor } from "./beamDemo.ts";
assert.ok(Math.abs(naturalFrequencies(0, 20)[3] - 40.64) < 0.05, "mode 4 ~40.6 Hz");
assert.ok(Math.abs(modulusFactor(20) - 1) < 1e-12);
assert.deepStrictEqual(h0Deaths([[0], [1], [3]]), [2, 1]); // MST of points on a line
const a = analyseBeam(0, 20), b = analyseBeam(0.45, 20);
assert.ok(a.signal.every(Number.isFinite) && a.deaths.length === a.cloud.length - 1);
console.log("ok tau", a.tau, b.tau, "pts", a.cloud.length, "entropy", a.entropy.toFixed(3), b.entropy.toFixed(3), "f1", a.frequencies[0].toFixed(2), b.frequencies[0].toFixed(2));
