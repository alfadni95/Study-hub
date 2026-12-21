// Each course is a channel of an oscilloscope: its own colour (`--ch` in globals.css) and its own
// signal. The signal is the progress display: a point per lecture, and the stretch leading to a
// point is solid once that lecture is done.

/** How many colours and signals there are; the seventh course starts again from the first. */
export const CHANNELS = 6;

const bump = (x: number, at: number, width: number) => Math.exp(-(((x - at) / width) ** 2));

/** The six signals, each about -1…1 over x = 0…1. */
const SHAPES: ((x: number) => number)[] = [
  (x) => Math.pow(0.12, x) * Math.cos(Math.floor(x * 18) * 0.95), // sampled and held, decaying
  (x) => 1.15 * (1 - Math.exp(-3.1 * x) * Math.cos(19 * x)) - 0.95, // step response settling
  (x) => 0.55 * Math.sin(x * 9) + 0.2 * Math.sin(x * 71) + 0.14 * Math.sin(x * 113 + 1), // measured, with noise
  (x) => Math.sin(x * 26) * Math.cos(x * 4.2) * 0.9, // two close frequencies beating
  (x) => 0.85 * Math.sin(2 * Math.PI * (1.2 * x + 2.6 * x * x)), // a sweep that speeds up
  (x) => 1.5 * (bump(x, 0.22, 0.05) + bump(x, 0.55, 0.05) + bump(x, 0.88, 0.05)) - 0.5 * (bump(x, 0.31, 0.05) + bump(x, 0.64, 0.05)) - 0.45, // pulses
];

const WIDTH = 600;
const SAMPLES = 240;

/** Height of a channel's signal at x (0…1), as a percentage from the top of its box. */
export function signalY(channel: number, x: number): number {
  const value = SHAPES[channel % CHANNELS](x);
  return 50 - 42 * Math.max(-1.1, Math.min(1.1, value));
}

/** Where each lecture's point sits along the signal, 0…1. */
export function signalPoints(count: number): number[] {
  if (count === 1) return [0.5];
  return Array.from({ length: count }, (_, i) => 0.05 + (0.9 * i) / (count - 1));
}

/** The signal between two places as an SVG path, in a box 600 wide and 100 high. */
export function signalPath(channel: number, from: number, to: number): string {
  const inside = Array.from({ length: SAMPLES - 1 }, (_, i) => (i + 1) / SAMPLES).filter((x) => x > from && x < to);
  return [from, ...inside, to].map((x, i) => `${i ? "L" : "M"}${+(x * WIDTH).toFixed(1)} ${signalY(channel, x).toFixed(1)}`).join("");
}

/** The solid part: the stretch before each done lecture, and the tail once all are done. */
export function donePath(channel: number, done: boolean[]): string {
  const points = signalPoints(done.length);
  const strokes: [from: number, to: number][] = [];
  done.forEach((isDone, i) => {
    if (!isDone) return;
    const from = i === 0 ? 0 : points[i - 1];
    const last = strokes.at(-1);
    if (last && last[1] === from) last[1] = points[i];
    else strokes.push([from, points[i]]);
  });
  if (done.length > 0 && done.every(Boolean)) strokes[0][1] = 1;
  return strokes.map(([from, to]) => signalPath(channel, from, to)).join("");
}
