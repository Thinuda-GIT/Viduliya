/**
 * Energy integration for power samples (This-PC monitor).
 *
 * Trapezoidal rule between consecutive samples. A gap longer than MAX_GAP_MS (sleep,
 * shutdown, app closed) adds zero energy: we never interpolate across a gap.
 */

export interface PowerSample {
  /** UTC epoch ms. */
  ts: number;
  watts: number;
}

/** Gaps longer than this between samples add no energy. */
export const MAX_GAP_MS = 30_000;

/** Wh between two samples (trapezoid), or 0 across a gap. */
export function segmentWh(a: PowerSample, b: PowerSample, maxGapMs = MAX_GAP_MS): number {
  const dt = b.ts - a.ts;
  if (dt <= 0 || dt > maxGapMs) return 0;
  return ((a.watts + b.watts) / 2) * (dt / 3_600_000);
}

/** Total Wh for a time-ordered list of samples. */
export function integrateWh(samples: PowerSample[], maxGapMs = MAX_GAP_MS): number {
  let wh = 0;
  for (let i = 1; i < samples.length; i++) wh += segmentWh(samples[i - 1], samples[i], maxGapMs);
  return wh;
}

/** kWh for a constant load: watts × hours ÷ 1000. */
export function kwhFor(watts: number, hours: number): number {
  return (watts * hours) / 1000;
}
