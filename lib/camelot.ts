/**
 * Harmonic mixing engine — Camelot wheel maths.
 *
 * Entirely offline: no API involved. Given two tracks' key + BPM this decides
 * whether they can be mixed, how well, and why.
 */

export type Letter = "A" | "B";

export interface Camelot {
  num: number; // 1..12
  letter: Letter; // A = minor, B = major
}

/** Camelot code -> conventional musical key name. */
const CAMELOT_TO_MUSICAL: Record<string, string> = {
  "1A": "Ab minor", "1B": "B major",
  "2A": "Eb minor", "2B": "F# major",
  "3A": "Bb minor", "3B": "Db major",
  "4A": "F minor", "4B": "Ab major",
  "5A": "C minor", "5B": "Eb major",
  "6A": "G minor", "6B": "Bb major",
  "7A": "D minor", "7B": "F major",
  "8A": "A minor", "8B": "C major",
  "9A": "E minor", "9B": "G major",
  "10A": "B minor", "10B": "D major",
  "11A": "F# minor", "11B": "A major",
  "12A": "Db minor", "12B": "E major",
};

/** Normalised musical key name -> Camelot code, built by inverting the table. */
const MUSICAL_TO_CAMELOT: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  const enharmonic: Record<string, string> = {
    "ab": "g#", "bb": "a#", "db": "c#", "eb": "d#", "gb": "f#",
  };
  for (const [code, name] of Object.entries(CAMELOT_TO_MUSICAL)) {
    const [root, mode] = name.split(" ");
    const r = root.toLowerCase();
    out[`${r} ${mode}`] = code;
    const alt = enharmonic[r];
    if (alt) out[`${alt} ${mode}`] = code;
  }
  return out;
})();

export function formatCamelot(c: Camelot): string {
  return `${c.num}${c.letter}`;
}

/** Parse "3A", "10b", " 7A " into a Camelot value. */
export function parseCamelot(input: string): Camelot | null {
  const m = String(input ?? "").trim().match(/^(\d{1,2})\s*([ABab])$/);
  if (!m) return null;
  const num = Number(m[1]);
  if (num < 1 || num > 12) return null;
  return { num, letter: m[2].toUpperCase() as Letter };
}

export function camelotToMusical(c: Camelot): string {
  return CAMELOT_TO_MUSICAL[formatCamelot(c)] ?? "unknown";
}

/**
 * Parse a musical key name into Camelot. Handles the many shapes providers use:
 * "Bb minor", "Bbm", "A# min", "D major", "F#", "C".
 */
export function musicalToCamelot(input: string): Camelot | null {
  let s = String(input ?? "").trim().toLowerCase();
  if (!s) return null;

  // A bare Camelot code may arrive here too.
  const direct = parseCamelot(s);
  if (direct) return direct;

  s = s.replace(/[♭]/g, "b").replace(/[♯]/g, "#");

  const m = s.match(/^([a-g])\s*([#b]?)\s*(.*)$/);
  if (!m) return null;
  const root = `${m[1]}${m[2]}`;
  const rest = m[3].replace(/[\s.\-_]/g, "");

  // Default to major when no mode is stated, matching common provider output.
  const isMinor = rest.startsWith("m") && !rest.startsWith("maj");
  const mode = isMinor ? "minor" : "major";

  const code = MUSICAL_TO_CAMELOT[`${root} ${mode}`];
  return code ? parseCamelot(code) : null;
}

/**
 * Accepts whatever a provider hands us — Camelot code, open-key code, or a
 * musical name — and returns Camelot.
 */
export function coerceKey(raw: unknown): Camelot | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return parseCamelot(s) ?? musicalToCamelot(s);
}

export type RelationId =
  | "perfect"
  | "energy-up"
  | "energy-down"
  | "relative"
  | "lift"
  | "drop"
  | "dominant"
  | "diagonal"
  | "clash";

export interface KeyRelation {
  id: RelationId;
  label: string;
  /** 0-100. Above ~70 is comfortable to mix. */
  score: number;
  blurb: string;
}

/**
 * Classify the move from key `a` to key `b` on the Camelot wheel.
 *
 * The wheel is circular, so distance is modulo 12. Same letter = staying in the
 * same mode (both minor or both major); switching letter changes mode.
 */
export function keyRelation(a: Camelot, b: Camelot): KeyRelation {
  const diff = (b.num - a.num + 12) % 12;
  const sameLetter = a.letter === b.letter;

  if (sameLetter) {
    switch (diff) {
      case 0:
        return {
          id: "perfect",
          label: "Perfect match",
          score: 100,
          blurb:
            "Same key. You can overlap these for as long as you like — nothing will ever clash, so this is the one case where a very long blend is safe.",
        };
      case 1:
        return {
          id: "energy-up",
          label: "+1 · energy up",
          score: 92,
          blurb:
            "One step clockwise. Lifts the energy slightly without changing mood. The classic way to build a set upward.",
        };
      case 11:
        return {
          id: "energy-down",
          label: "−1 · energy down",
          score: 90,
          blurb:
            "One step anticlockwise. Softens the energy — good for bringing a peak back down without it feeling like a crash.",
        };
      case 2:
        return {
          id: "lift",
          label: "+2 · big lift",
          score: 70,
          blurb:
            "Two steps up. Noticeably brighter, but the overlap window is tighter — keep the blend shorter and swap the bass early.",
        };
      case 10:
        return {
          id: "drop",
          label: "−2 · big drop",
          score: 66,
          blurb:
            "Two steps down. Works, but it can feel deflating if you linger. Move through it fairly quickly.",
        };
      case 7:
        return {
          id: "dominant",
          label: "+7 · dominant jump",
          score: 64,
          blurb:
            "A dominant-key jump. Musically strong but abrupt — best as a short, deliberate transition rather than a blend.",
        };
      default:
        return {
          id: "clash",
          label: "Key clash",
          score: 22,
          blurb:
            "These keys fight each other. Only mix them if you cut rather than blend, or filter one track's melody out entirely.",
        };
    }
  }

  if (diff === 0) {
    return {
      id: "relative",
      label: "Relative major/minor",
      score: 88,
      blurb:
        "Same number, opposite letter — relative major/minor. The notes are shared, so it's harmonically safe, but the mood flips (brighter or darker). A great emotional pivot.",
    };
  }

  if (diff === 1 || diff === 11) {
    return {
      id: "diagonal",
      label: "Diagonal move",
      score: 56,
      blurb:
        "One step around the wheel plus a mode change. Usable, but only with careful EQ — don't let both melodies play together for long.",
    };
  }

  return {
    id: "clash",
    label: "Key clash",
    score: 20,
    blurb:
      "Too far apart on the wheel with a mode change on top. Treat this as a cut, not a mix.",
  };
}

export type TempoMode = "direct" | "half" | "double";

export interface BpmRelation {
  /** Signed percentage change from seed to candidate, at the chosen mode. */
  pct: number;
  mode: TempoMode;
  /** Effective candidate BPM after any half/double-time interpretation. */
  effective: number;
  label: string;
  score: number;
  blurb: string;
}

/**
 * Compare two tempos. Beyond a straight comparison this checks half- and
 * double-time, since a 75 BPM track sits perfectly over a 150 BPM one.
 */
export function bpmRelation(seed: number, cand: number): BpmRelation {
  const candidates: Array<{ mode: TempoMode; bpm: number }> = [
    { mode: "direct", bpm: cand },
    { mode: "double", bpm: cand * 2 },
    { mode: "half", bpm: cand / 2 },
  ];

  let best = candidates[0];
  let bestPct = ((cand - seed) / seed) * 100;
  for (const c of candidates) {
    const pct = ((c.bpm - seed) / seed) * 100;
    if (Math.abs(pct) < Math.abs(bestPct)) {
      best = c;
      bestPct = pct;
    }
  }

  const abs = Math.abs(bestPct);
  const suffix =
    best.mode === "direct"
      ? ""
      : best.mode === "double"
        ? " (double-time — play it over the faster track)"
        : " (half-time — the faster track rides on top)";

  let score: number;
  let label: string;
  let blurb: string;

  if (abs <= 1) {
    score = 100;
    label = "Locked";
    blurb = `Effectively identical tempo${suffix}. No pitch adjustment needed.`;
  } else if (abs <= 3) {
    score = 88;
    label = `${bestPct > 0 ? "+" : ""}${bestPct.toFixed(1)}%`;
    blurb = `A small nudge${suffix}. Well inside what beatmatching hides — nobody will hear the pitch shift.`;
  } else if (abs <= 6) {
    score = 68;
    label = `${bestPct > 0 ? "+" : ""}${bestPct.toFixed(1)}%`;
    blurb = `A real stretch${suffix}. Still mixable, but vocals start to sound slightly off. Keep the overlap short.`;
  } else if (abs <= 10) {
    score = 34;
    label = `${bestPct > 0 ? "+" : ""}${bestPct.toFixed(1)}%`;
    blurb = `Too far apart to blend cleanly${suffix}. Vocals will audibly warp — use a cut instead.`;
  } else {
    score = 8;
    label = `${bestPct > 0 ? "+" : ""}${bestPct.toFixed(1)}%`;
    blurb = `Not a tempo match${suffix}. These two don't belong next to each other unless you hard-cut on a drop.`;
  }

  return { pct: bestPct, mode: best.mode, effective: best.bpm, label, score, blurb };
}

/** Every key that mixes acceptably with the given one, best first. */
export function compatibleKeys(from: Camelot, minScore = 60): Array<{ key: Camelot; relation: KeyRelation }> {
  const out: Array<{ key: Camelot; relation: KeyRelation }> = [];
  for (let num = 1; num <= 12; num++) {
    for (const letter of ["A", "B"] as Letter[]) {
      const key = { num, letter };
      const relation = keyRelation(from, key);
      if (relation.score >= minScore) out.push({ key, relation });
    }
  }
  return out.sort((x, y) => y.relation.score - x.relation.score);
}

export interface PairScore {
  overall: number;
  key: KeyRelation | null;
  bpm: BpmRelation | null;
  verdict: "perfect" | "strong" | "workable" | "risky" | "avoid";
}

/**
 * Combined compatibility. Tempo is weighted a little higher than key because a
 * tempo mismatch is immediately audible, whereas a key clash can be EQ'd around.
 */
export function scorePair(
  seed: { bpm?: number | null; key?: Camelot | null },
  cand: { bpm?: number | null; key?: Camelot | null },
): PairScore {
  const key = seed.key && cand.key ? keyRelation(seed.key, cand.key) : null;
  const bpm =
    seed.bpm && cand.bpm ? bpmRelation(seed.bpm, cand.bpm) : null;

  let overall: number;
  if (key && bpm) overall = Math.round(bpm.score * 0.55 + key.score * 0.45);
  else if (bpm) overall = Math.round(bpm.score * 0.8);
  else if (key) overall = Math.round(key.score * 0.7);
  else overall = 0;

  const verdict: PairScore["verdict"] =
    overall >= 92 ? "perfect"
    : overall >= 78 ? "strong"
    : overall >= 60 ? "workable"
    : overall >= 40 ? "risky"
    : "avoid";

  return { overall, key, bpm, verdict };
}
