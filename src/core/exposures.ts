// The order of everyday exposures. Severity, exposure and ease are our editorial estimates (kb/exposures, `priority`);
// the grade comes from the cited claim the severity rests on. docs/METHODOLOGY.md publishes the rule.
import type { ExposureClaimT, ExposureT } from "../kb/schema.ts";

/** Each step of severity weighs about twice the one below it; step 1 is "no harm shown at real doses". */
export const SEVERITY_WEIGHT = { 1: 0.5, 2: 2, 3: 4, 4: 8, 5: 16 } as const;
export const GRADE_WEIGHT = { A: 1, B: 0.85, C: 0.65, D: 0.35 } as const;

/** The effect claim the severity is about: the validator guarantees exactly one. */
export function rankingClaim(x: ExposureT): ExposureClaimT {
  return x.claims.find((c) => c.ranks)!;
}

/** Sorts the list and nothing else. The API returns the parts and the rank, never this number. */
export function orderWeight(x: ExposureT): number {
  return SEVERITY_WEIGHT[x.priority.severity] * x.priority.exposure * GRADE_WEIGHT[rankingClaim(x).grade];
}

export interface RankedExposure {
  entry: ExposureT;
  /** Ties share a rank. Null for severity 1: a thing with no harm shown is listed, never ranked as a hazard. */
  rank: number | null;
}

export function rankExposures(entries: ExposureT[]): RankedExposure[] {
  const weighed = entries.map((entry) => ({ entry, w: orderWeight(entry) })).sort((a, b) =>
    b.w - a.w || b.entry.priority.severity - a.entry.priority.severity || (a.entry.id < b.entry.id ? -1 : 1)
  );
  const ranked = weighed.filter((x) => x.entry.priority.severity > 1);
  const rest = weighed.filter((x) => x.entry.priority.severity === 1);
  return [
    // Rounded so that float noise never splits a tie.
    ...ranked.map((x) => ({
      entry: x.entry,
      rank: 1 + ranked.filter((y) => Math.round((y.w - x.w) * 1e6) > 0).length,
    })),
    ...rest.map((x) => ({ entry: x.entry, rank: null })),
  ];
}
