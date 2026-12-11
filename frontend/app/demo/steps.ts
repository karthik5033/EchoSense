// Faculty demo steps: one route each under /demo/<id>.
export const DEMO_STEPS = [
  { id: "question", n: "01", t: "The question", d: "What TopoAE asks and why" },
  { id: "beam-lab", n: "02", t: "Live beam lab", d: "Simulated girder, Takens embedding, H0 barcode" },
  { id: "vibration", n: "03", t: "Vibration results", d: "TopoAE vs spectral, CNN and LSTM" },
  { id: "fleet", n: "04", t: "Fleet model", d: "Real PA NBI condition classifier" },
  { id: "case-study", n: "05", t: "Case-study bridge", d: "Load rating and Markov life" },
  { id: "takeaways", n: "06", t: "Takeaways", d: "What holds up and what does not" },
  { id: "try-it", n: "07", t: "Try another bridge", d: "Run it on 11 real datasets or your CSV" },
] as const;
