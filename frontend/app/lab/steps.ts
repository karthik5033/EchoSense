// Lab steps: one route each under /lab/<id>. Shared by the layout, step bar, pages and presenter tour.
export const LAB_STEPS = [
  { id: "dataset", n: "00", t: "Your data", d: "10 real datasets or your own CSV" },
  { id: "data", n: "01", t: "Data", d: "Synthetic beam testbed + 15 years of real PA NBI records" },
  { id: "twin", n: "02", t: "Physics twin", d: "FE girder, modes, curvature damage localisation" },
  { id: "topology", n: "03", t: "Topology", d: "Takens embedding, Rips H0/H1 persistence" },
  { id: "features", n: "04", t: "ML features", d: "3D feature space, live leave-one-out benchmark" },
  { id: "monitoring", n: "05", t: "Detection", d: "Year-long stream, temperature model, BOCD" },
  { id: "fleet", n: "06", t: "Fleet ML", d: "k-means fleet, condition classifiers" },
  { id: "life", n: "07", t: "Life & rating", d: "Absorbing Markov chain, LRFR load rating" },
  { id: "evidence", n: "08", t: "Evidence", d: "Confusion matrices, baselines, honest reading" },
] as const;

export type LabStepId = (typeof LAB_STEPS)[number]["id"];
