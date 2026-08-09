/**
 * Discovery pipeline: seed track -> compatible next tracks.
 *
 * Ordered cheapest-filter-first, because Deezer is rate limited and only ~half
 * its catalogue carries a tempo:
 *
 *   1. Resolve the seed, analysing its preview for key (and tempo if missing).
 *   2. Expand outward through Deezer's related-artist graph. Related artists
 *      are already genre-adjacent, so this *is* the genre match — no genre
 *      taxonomy of our own is needed, which keeps the app genre-agnostic.
 *   3. Fetch full track records to obtain tempo.
 *   4. Filter on tempo — the hard constraint.
 *   5. Analyse only the survivors for musical key (~50ms each), since the
 *      survivor set is small and key extraction is cheap.
 *
 * Deep scan additionally analyses tracks Deezer has no tempo for, recovering
 * candidates that would otherwise be invisible — at the cost of ~450ms each.
 */

import {
  resolveSeed,
  getRelatedArtists,
  getArtistTopTracks,
  getTrack,
  getAlbumGenres,
  mapLimit,
  trackDedupeKey,
  type DeezerTrack,
  type SeedTrack,
} from "./deezer";
import { coerceKey, formatCamelot, scorePair, bpmRelation, type Camelot } from "./camelot";
import { recommendTransition, type TransitionRecipe } from "./transitions";
import { tryAnalyzeTrack, flushCache, FfmpegMissingError } from "./analyze";

export interface MatchOptions {
  tolerance?: number;
  artistBreadth?: number;
  perArtist?: number;
  limit?: number;
  /** Seed key typed by the user, overriding local analysis. */
  seedKeyOverride?: string | null;
  /** Seed BPM typed by the user, overriding both Deezer and analysis. */
  seedBpmOverride?: number | null;
  /** Also analyse tracks Deezer has no tempo for. Slower, more results. */
  deepScan?: boolean;
  /** How many survivors to analyse for key. */
  analyzeDepth?: number;
}

export interface Candidate {
  track: DeezerTrack;
  genres: string[];
  genreOverlap: number;
  camelot: string | null;
  keyName: string | null;
  keyStrength: number | null;
  /** True when the tempo came from local analysis rather than Deezer. */
  tempoAnalysed: boolean;
  score: number;
  verdict: string;
  keyRelation: { label: string; blurb: string; score: number } | null;
  bpmRelation: { label: string; blurb: string; score: number; mode: string } | null;
  transition: TransitionRecipe;
}

export interface MatchResult {
  seed: SeedTrack & {
    camelot: string | null;
    keyName: string | null;
    keyStrength: number | null;
  };
  candidates: Candidate[];
  diagnostics: {
    artistsWalked: number;
    tracksInspected: number;
    tracksWithTempo: number;
    tempoRecovered: number;
    keysAnalysed: number;
    elapsedMs: number;
    notes: string[];
  };
}

function overlapCount(a: string[], b: string[]): number {
  const set = new Set(a.map((x) => x.toLowerCase()));
  return b.filter((x) => set.has(x.toLowerCase())).length;
}

export async function findMatches(
  seedId: number,
  opts: MatchOptions = {},
): Promise<MatchResult> {
  const started = Date.now();
  const tolerance = opts.tolerance ?? 6;
  const artistBreadth = opts.artistBreadth ?? 16;
  const perArtist = opts.perArtist ?? 10;
  const limit = opts.limit ?? 40;
  const analyzeDepth = opts.analyzeDepth ?? 20;
  const notes: string[] = [];
  let ffmpegMissing = false;

  // --- 1. Seed -------------------------------------------------------------
  const seed = await resolveSeed(seedId);

  let seedBpm = opts.seedBpmOverride ?? seed.bpm ?? 0;
  let seedCamelot: Camelot | null = opts.seedKeyOverride
    ? coerceKey(opts.seedKeyOverride)
    : null;
  let seedKeyName: string | null = null;
  let seedKeyStrength: number | null = null;

  if (!seedCamelot || !seedBpm) {
    try {
      const a = await tryAnalyzeTrack(seed.id, seed.preview, !seedBpm);
      if (a) {
        if (!seedCamelot && a.camelot) {
          seedCamelot = coerceKey(a.camelot);
          seedKeyName = a.keyName;
          seedKeyStrength = a.keyStrength;
        }
        if (!seedBpm && a.bpm) seedBpm = a.bpm;
      }
    } catch (err) {
      if (err instanceof FfmpegMissingError) {
        ffmpegMissing = true;
        notes.push(err.message);
      }
    }
  }

  if (!seedBpm) {
    notes.push(
      `No tempo could be determined for "${seed.title}". Enter the BPM shown in Spotify's transition editor.`,
    );
  }

  // --- 2. Expand through the related-artist graph --------------------------
  const related = await getRelatedArtists(seed.artistId, artistBreadth);
  const artistIds = [seed.artistId, ...related.map((r) => r.id)].filter(Boolean);

  const topLists = await mapLimit(artistIds, 6, (id) => getArtistTopTracks(id, perArtist));
  const rawIds = Array.from(
    new Set(topLists.flat().map((t) => t.id).filter((id) => id && id !== seedId)),
  );

  // --- 3. Full records for tempo -------------------------------------------
  let lookupFailures = 0;
  const full = await mapLimit(rawIds, 8, (id) => getTrack(id), () => {
    lookupFailures++;
  });
  if (lookupFailures > 0) {
    notes.push(
      `${lookupFailures} of ${rawIds.length} track lookups failed (usually Deezer rate limiting). Try again in a moment for a fuller list.`,
    );
  }

  const withTempo = full.filter((t) => t.bpm > 0);
  const withoutTempo = full.filter((t) => t.bpm === 0 && t.preview);

  // --- 4. Tempo filter (half/double aware) ---------------------------------
  const inWindow = (bpm: number) =>
    seedBpm > 0 ? Math.abs(bpmRelation(seedBpm, bpm).pct) <= tolerance : true;

  const analysedTempo = new Set<number>();
  let pool: DeezerTrack[] = withTempo.filter((t) => inWindow(t.bpm));

  // Deep scan: recover tracks Deezer has no tempo for.
  if (opts.deepScan && seedBpm > 0 && !ffmpegMissing && withoutTempo.length > 0) {
    const budget = withoutTempo.slice(0, 60);
    const recovered = await mapLimit(budget, 4, async (t) => {
      const a = await tryAnalyzeTrack(t.id, t.preview, true);
      return a?.bpm ? { ...t, bpm: a.bpm } : null;
    });
    for (const t of recovered) {
      if (t && inWindow(t.bpm)) {
        analysedTempo.add(t.id);
        pool.push(t);
      }
    }
  } else if (withoutTempo.length > 0 && !opts.deepScan) {
    notes.push(
      `${withoutTempo.length} tracks were skipped because Deezer has no tempo for them. Turn on Deep scan to analyse their audio and recover them.`,
    );
  }

  // Collapse duplicate recordings (collabs surface under both artists).
  const seen = new Set<string>();
  pool = pool.filter((t) => {
    const k = trackDedupeKey(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  pool.sort((a, b) => b.rank - a.rank);
  pool = pool.slice(0, limit);

  // --- 5. Enrich survivors --------------------------------------------------
  const genreMap = new Map<number, string[]>();
  await mapLimit(pool, 6, async (t) => {
    genreMap.set(t.id, await getAlbumGenres(t.albumId).catch(() => []));
  });

  const analysisMap = new Map<
    number,
    { camelot: string | null; keyName: string | null; keyStrength: number | null }
  >();

  if (!ffmpegMissing) {
    const toAnalyse = pool.slice(0, analyzeDepth);
    // Downloading the previews dominates the wall time; the WASM analysis
    // itself is ~50ms and serialises naturally on the event loop.
    const results = await mapLimit(toAnalyse, 8, async (t) => {
      const a = await tryAnalyzeTrack(t.id, t.preview, false);
      return { id: t.id, a };
    });
    for (const r of results) {
      if (r.a) {
        analysisMap.set(r.id, {
          camelot: r.a.camelot,
          keyName: r.a.keyName,
          keyStrength: r.a.keyStrength,
        });
      }
    }

    const failed = toAnalyse.length - analysisMap.size;
    if (failed > 0) {
      notes.push(
        `${failed} of the top ${toAnalyse.length} tracks could not be analysed (no preview, or the download failed), so they are ranked on tempo alone.`,
      );
    }
    if (pool.length > analyzeDepth) {
      notes.push(
        `Keys were analysed for the top ${analyzeDepth} matches. Open any track further down to analyse it on demand.`,
      );
    }
  }

  await flushCache();

  // --- 6. Score and recommend -----------------------------------------------
  const candidates: Candidate[] = pool.map((track) => {
    const genres = genreMap.get(track.id) ?? [];
    const info = analysisMap.get(track.id);
    const camelot = info?.camelot ? coerceKey(info.camelot) : null;

    const pair = scorePair(
      { bpm: seedBpm || null, key: seedCamelot },
      { bpm: track.bpm || null, key: camelot },
    );

    const genreOverlap = overlapCount(seed.genres, genres);
    const score = Math.min(100, pair.overall + (genreOverlap > 0 ? 4 : 0));

    const transition = recommendTransition({
      key: pair.key,
      bpm: pair.bpm,
      energy: "unknown",
      outgoingVocal: "unknown",
      incomingVocal: "unknown",
    });

    return {
      track,
      genres,
      genreOverlap,
      camelot: camelot ? formatCamelot(camelot) : null,
      keyName: info?.keyName ?? null,
      keyStrength: info?.keyStrength ?? null,
      tempoAnalysed: analysedTempo.has(track.id),
      score,
      verdict: pair.verdict,
      keyRelation: pair.key
        ? { label: pair.key.label, blurb: pair.key.blurb, score: pair.key.score }
        : null,
      bpmRelation: pair.bpm
        ? {
            label: pair.bpm.label,
            blurb: pair.bpm.blurb,
            score: pair.bpm.score,
            mode: pair.bpm.mode,
          }
        : null,
      transition,
    };
  });

  candidates.sort((a, b) => b.score - a.score || b.track.rank - a.track.rank);

  return {
    seed: {
      ...seed,
      bpm: seedBpm,
      camelot: seedCamelot ? formatCamelot(seedCamelot) : null,
      keyName: seedKeyName,
      keyStrength: seedKeyStrength,
    },
    candidates,
    diagnostics: {
      artistsWalked: artistIds.length,
      tracksInspected: full.length,
      tracksWithTempo: withTempo.length,
      tempoRecovered: analysedTempo.size,
      keysAnalysed: analysisMap.size,
      elapsedMs: Date.now() - started,
      notes,
    },
  };
}
