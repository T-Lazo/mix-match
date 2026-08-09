/**
 * Transition recommender for Spotify's "Edit transition" beta.
 *
 * The option strings below are transcribed verbatim from the four dropdowns
 * (Volume / EQ / Filter / Effects) and the preset row, so a recommendation can
 * be applied by picking the exact same labels in the UI.
 *
 * Nothing here is genre-specific. Recommendations are derived from the measured
 * relationship between the two tracks: tempo gap, key relationship, and the
 * optional energy/vocal hints the user supplies.
 */

import type { KeyRelation, BpmRelation } from "./camelot";

export const VOLUME_OPTIONS = [
  "Smooth crossfade",
  "Overlap",
  "Fade in fade out",
  "Cut in fade out",
  "Fade in cut out",
  "Centre cut",
  "Crossfade",
  "Fade in fast out",
] as const;

export const EQ_OPTIONS = [
  "Centre bass swap",
  "End bass swap",
  "Start bass swap",
  "3-band fade",
  "Quick bass cut",
  "Long bass cut",
  "Start fade out",
  "Bass fade out",
  "None",
] as const;

export const FILTER_OPTIONS = [
  "Low-pass filter out",
  "Low-pass filter in",
  "Low-pass filter in low-pass filter out",
  "Low-pass filter in high-pass filter out",
  "High-pass filter out",
  "High-pass filter in",
  "High-pass filter in high-pass filter out",
  "High-pass filter in low-pass filter out",
  "High-pass filter half out",
  "Noise out end",
  "None",
] as const;

export const EFFECTS_OPTIONS = [
  "Reverb out centre",
  "Reverb cut end",
  "Reverb out end",
  "Delay ½ cut end",
  "Delay ¾ cut end",
  "Echo ½ cut end",
  "Echo ½ out end",
  "Echo ¾ cut end",
  "Echo ¾ out end",
  "Echo 1 cut end",
  "Echo 1 out end",
  "None",
] as const;

export const PRESET_OPTIONS = [
  "Auto",
  "Fade",
  "Rise",
  "Blend",
  "Wave",
  "Melt",
  "Slam",
  "Dissolve",
  "Surge",
  "Afterglow",
  "No transition",
] as const;

export const BAR_OPTIONS = [4, 8, 16, 32] as const;

export type VolumeOption = (typeof VOLUME_OPTIONS)[number];
export type EqOption = (typeof EQ_OPTIONS)[number];
export type FilterOption = (typeof FILTER_OPTIONS)[number];
export type EffectsOption = (typeof EFFECTS_OPTIONS)[number];
export type PresetOption = (typeof PRESET_OPTIONS)[number];

export type EnergyMove = "build" | "hold" | "drop" | "unknown";
export type VocalState = "vocal" | "instrumental" | "unknown";

export interface TransitionInput {
  key: KeyRelation | null;
  bpm: BpmRelation | null;
  /** Where the outgoing track ends and the incoming one begins, energy-wise. */
  energy?: EnergyMove;
  outgoingVocal?: VocalState;
  incomingVocal?: VocalState;
}

export interface TransitionRecipe {
  bars: number;
  volume: VolumeOption;
  eq: EqOption;
  filter: FilterOption;
  effects: EffectsOption;
  /** Closest built-in preset, if one is a decent substitute for the custom stack. */
  nearestPreset: PresetOption;
  /** Plain-English reasons, one per decision. This is the teaching part. */
  rationale: string[];
  /** Things that will go wrong if they're careless. */
  warnings: string[];
  strategy: "long-blend" | "short-blend" | "cut" | "filter-swap" | "effect-bridge";
}

/**
 * Pick a transition. The shape of the decision is:
 *
 *   1. Tempo decides whether a blend is even possible.
 *   2. Key decides how long the two can overlap before it sounds wrong.
 *   3. Energy and vocals then fine-tune the filter and effect choices.
 */
export function recommendTransition(input: TransitionInput): TransitionRecipe {
  const { key, bpm } = input;
  const energy = input.energy ?? "unknown";
  const outVox = input.outgoingVocal ?? "unknown";
  const inVox = input.incomingVocal ?? "unknown";

  const rationale: string[] = [];
  const warnings: string[] = [];

  const tempoScore = bpm?.score ?? 50;
  const keyScore = key?.score ?? 50;
  const bothVocal = outVox === "vocal" && inVox === "vocal";

  // ---- 1. Strategy from tempo, then constrained by key -------------------
  let strategy: TransitionRecipe["strategy"];

  if (tempoScore < 40) {
    strategy = "cut";
    rationale.push(
      `Tempo gap is too wide to beatmatch (${bpm?.label ?? "unknown"}), so a blend would warp audibly. Cutting on a phrase boundary is the honest option.`,
    );
  } else if (keyScore < 40) {
    strategy = "filter-swap";
    rationale.push(
      `Tempos line up but the keys clash (${key?.label ?? "unknown"}). The fix is to never let both melodies sound at once — filter one out as the other comes in.`,
    );
  } else if (tempoScore >= 88 && keyScore >= 88) {
    strategy = "long-blend";
    rationale.push(
      `Tempo and key are both strong (${bpm?.label ?? "?"}, ${key?.label ?? "?"}), which is the rare case where a long overlap actually rewards you.`,
    );
  } else if (energy === "drop") {
    strategy = "effect-bridge";
    rationale.push(
      "You're bringing the energy down, so the transition itself should carry the moment — a tail of reverb or echo covers the gap better than a straight fade.",
    );
  } else {
    strategy = "short-blend";
    rationale.push(
      `Workable but not perfect (${bpm?.label ?? "?"}, ${key?.label ?? "?"}). Keep the overlap short enough that the imperfection never gets time to register.`,
    );
  }

  // ---- 2. Base recipe per strategy ---------------------------------------
  let bars: number;
  let volume: VolumeOption;
  let eq: EqOption;
  let filter: FilterOption;
  let effects: EffectsOption;
  let nearestPreset: PresetOption;

  switch (strategy) {
    case "long-blend":
      bars = 16;
      volume = "Overlap";
      eq = "3-band fade";
      filter = "Low-pass filter in high-pass filter out";
      effects = "Echo ½ cut end";
      nearestPreset = "Blend";
      rationale.push(
        "Overlap keeps both tracks near full volume through the middle instead of dipping — that's what makes a blend feel continuous rather than like two songs taking turns.",
        "3-band fade trades lows, mids and highs across gradually, so the two kick drums never stack up and muddy the low end.",
        "Low-pass in / high-pass out means the incoming track arrives dull and warms up while the outgoing one thins out — the frequency ranges hand over instead of competing.",
      );
      break;

    case "short-blend":
      bars = 8;
      volume = "Smooth crossfade";
      eq = "Quick bass cut";
      filter = "Low-pass filter in high-pass filter out";
      effects = "Echo ½ cut end";
      nearestPreset = "Fade";
      rationale.push(
        "Smooth crossfade over 8 bars gives you the feel of a blend without leaving the two tracks exposed together long enough to expose the mismatch.",
        "Quick bass cut pulls the outgoing low end early, which is where clashing tracks sound worst.",
      );
      break;

    case "cut":
      bars = 4;
      volume = "Cut in fade out";
      eq = "Quick bass cut";
      filter = "High-pass filter out";
      effects = "Echo ½ cut end";
      nearestPreset = "Slam";
      rationale.push(
        "Cut in fade out drops the new track in at full level — with tempos this far apart, a decisive arrival reads as intentional where a fade would just sound broken.",
        "High-pass filter out thins the outgoing track as it leaves so it doesn't fight the new kick.",
        "Echo ½ cut end throws a half-beat echo tail on the outgoing track, which papers over the seam and buys you a moment of cover.",
      );
      warnings.push("Land this exactly on a phrase boundary — a mistimed cut is far more obvious than a mistimed blend.");
      break;

    case "filter-swap":
      bars = 8;
      volume = "Fade in fade out";
      eq = "Start bass swap";
      filter = "Low-pass filter in high-pass filter out";
      effects = "Echo ¾ cut end";
      nearestPreset = "Melt";
      rationale.push(
        "With clashing keys the melodies must not overlap, so each track is confined to its own end of the spectrum for the whole transition.",
        "Start bass swap hands the low end over immediately — bass is where key clashes are most audible, so it should never be shared.",
      );
      warnings.push("Don't extend this past 8 bars. The longer both melodies are audible, the more the clash surfaces.");
      break;

    case "effect-bridge":
      bars = 16;
      volume = "Fade in fade out";
      eq = "Long bass cut";
      filter = "Low-pass filter out";
      effects = "Reverb out end";
      nearestPreset = "Dissolve";
      rationale.push(
        "Reverb out end lets the outgoing track bloom and dissolve rather than simply getting quieter — that's what makes a comedown feel deliberate.",
        "Low-pass filter out rolls the highs off as it leaves, so the track sinks away instead of cutting off.",
      );
      break;
  }

  // ---- 3. Energy adjustments ---------------------------------------------
  if (energy === "build" && strategy !== "cut") {
    filter = "High-pass filter in";
    effects = "Echo ¾ cut end";
    nearestPreset = strategy === "long-blend" ? "Rise" : "Surge";
    rationale.push(
      "Because you're building energy, the incoming track high-passes in — it enters thin and gains its bass as it takes over, which creates lift rather than just arriving.",
    );
  }

  if (energy === "drop" && strategy === "long-blend") {
    effects = "Reverb out centre";
    nearestPreset = "Afterglow";
    rationale.push(
      "Reverb out centre puts the wash in the middle of the transition, softening the handover so the drop in energy lands gently.",
    );
  }

  // ---- 4. Vocal handling --------------------------------------------------
  if (bothVocal) {
    volume = "Centre cut";
    if (bars > 8) bars = 8;
    rationale.push(
      "Both tracks have vocals. Centre cut ducks the middle of the transition, so the two vocal lines never sit on top of each other — two people singing different words at once is the single most obvious mixing mistake.",
    );
    warnings.push("Two vocals overlapping is far more noticeable than any key or tempo error. Shorten this further if it still sounds crowded.");
  } else if (outVox === "vocal" && inVox === "instrumental") {
    rationale.push(
      "The outgoing vocal can run over the incoming instrumental — that's a free, clean-sounding transition, so let the vocal finish its phrase.",
    );
    if (bars < 16 && strategy !== "cut") bars = 16;
  }

  // ---- 5. Tempo-specific warnings ----------------------------------------
  if (bpm && Math.abs(bpm.pct) > 3 && Math.abs(bpm.pct) <= 6) {
    warnings.push(
      `A ${bpm.pct > 0 ? "+" : ""}${bpm.pct.toFixed(1)}% pitch change will colour any vocal. Keep the overlap tight so it passes unnoticed.`,
    );
  }
  if (bpm && bpm.mode !== "direct") {
    warnings.push(
      `This is a ${bpm.mode}-time match. Check the beat grid lines up in the editor — the app can pick the wrong multiple.`,
    );
  }

  return { bars, volume, eq, filter, effects, nearestPreset, rationale, warnings, strategy };
}
