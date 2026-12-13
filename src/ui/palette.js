// UI colours (linear RGB) and small easing helpers, shared by the experience and the story.
export const COLD = [0.56, 0.70, 0.85];
export const WARM = [0.95, 0.66, 0.32];
export const DIM = [0.42, 0.46, 0.52];
export const INK = [0.86, 0.89, 0.93];
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const range = (P, [a, b]) => clamp01((P - a) / (b - a));
