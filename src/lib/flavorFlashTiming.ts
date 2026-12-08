import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";

/**
 * The flavor flash's clock, and the one piece of arithmetic the wheel and the
 * planner must agree on: how long a flavor's spoke is for a given score.
 *
 * Kept free of imports from components so both `FlavorConstellation` (which
 * draws the spokes) and `lib/flavorFlash` (which decides which of them grow)
 * can read it without a cycle.
 *
 * Milliseconds from the moment the flash opens (the approved mockup's
 * `__flavorFlash.timing`): the overlay is in by 200; the wheel's other spokes
 * dim 250-450; the posted dish's spokes start at 450, staggered 80ms apart,
 * each kicking in 1-3 bumps `BUMP_GAP` apart (a bump is `BUMP_D` long, so they
 * never overlap), all settled by ~1400 even for five spokes of three bumps; the "+N flavors" line is up by 1800;
 * everything undims 2000-2300; the overlay leaves 2450-2750; over at 2900.
 */
export const FLASH = {
  IN: 200,
  DIM0: 250,
  DIMD: 200,
  GROW: 450,
  STAG: 80,
  /** One bump: the tip kicks out and springs back while the real change is applied a third at a time. */
  BUMP_D: 190,
  /** Start-to-start between a spoke's bumps. */
  BUMP_GAP: 200,
  LINE0: 1500,
  LINED: 300,
  UND0: 2000,
  UND1: 2300,
  OUT0: 2450,
  OUT1: 2750,
  END: 2900,
  /** Reduced motion: the grown wheel, held still, then gone. */
  RT: 2400,
  RMHOLD: 1200,
} as const;

/** Spoke length scale, shared with the profile wheel (FlavorConstellation's K). */
export const SPOKE_K = 88;

/**
 * How far a spoke tip kicks outward on each bump, in the wheel's own units:
 * 16% of the longest spoke (1.05 x SPOKE_K). Fixed, so every account sees the
 * same beat however little its real spokes moved. Spoke, label and tip pulse
 * all ride the kick; once the bumps end the spoke sits at its real length.
 */
export const KICK_LEN = Math.round(0.16 * 1.05 * SPOKE_K);

/** The wheel's own rule: 0.4 + 0.65 x score against the strongest flavor; a flavor not on the wheel yet is a stub. */
export function spokeLength(score: number, maxScore: number): number {
  if (!(score > 0)) return 5;
  const rel = Math.max(0, Math.min(1, score / Math.max(0.01, maxScore)));
  return (0.4 + 0.65 * rel) * SPOKE_K;
}

/** What the wheel needs to play the flash: the wheel as it was, and which flavors grow. `data` is the wheel as it is now. */
export type FlavorFlashSpec = {
  before: FlavorWheel;
  /** Flavor names (the wheel's own) the posted dish grows, in stagger order. */
  names: string[];
  /** Bumps per flavor (1-3, from how much of it is in the dish); missing means 1. Each is a fixed `KICK_LEN` kick. */
  bumps: Record<string, number>;
  /** The wheel installs its redraw here; the overlay calls it with ms since opening. */
  drive: { current: ((tMs: number) => void) | null };
};
