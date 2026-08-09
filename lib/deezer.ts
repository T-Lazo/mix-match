/**
 * Deezer provider.
 *
 * Deezer's catalogue endpoints need no API key and no OAuth. They give us
 * search, tempo, genre, related-artist discovery, a 30-second preview and a
 * popularity rank — everything except musical key.
 *
 * Caveat worth knowing: `bpm` is only populated on roughly half of tracks, and
 * is 0 when absent. The discovery pipeline over-fetches to compensate.
 */

const API = "https://api.deezer.com";

export interface DeezerTrack {
  id: number;
  title: string;
  artist: string;
  artistId: number;
  albumId: number;
  albumTitle: string;
  cover: string | null;
  preview: string | null;
  /** 0 when Deezer has no tempo for this track. */
  bpm: number;
  duration: number;
  rank: number;
  link: string;
}

export interface SeedTrack extends DeezerTrack {
  genres: string[];
}

/** Simple process-local cache. */
const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 1000 * 60 * 30;

/**
 * Deezer allows roughly 50 requests per 5 seconds per IP, and signals breach
 * with an `error` object inside an HTTP 200 body. Without this limiter the
 * discovery walk bursts straight past the quota and silently loses most of its
 * candidates, so every request passes through a sliding-window gate.
 */
const RATE_WINDOW_MS = 5_000;
const RATE_MAX = 42; // deliberately under 50 to leave headroom
let recentCalls: number[] = [];

async function throttle(): Promise<void> {
  for (;;) {
    const now = Date.now();
    recentCalls = recentCalls.filter((t) => now - t < RATE_WINDOW_MS);
    if (recentCalls.length < RATE_MAX) {
      recentCalls.push(now);
      return;
    }
    const waitFor = RATE_WINDOW_MS - (now - recentCalls[0]) + 25;
    await new Promise((r) => setTimeout(r, waitFor));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get<T>(path: string, attempt = 0): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;

  await throttle();

  const res = await fetch(`${API}${path}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Deezer ${res.status} on ${path}`);

  const json = (await res.json()) as T & {
    error?: { message?: string; code?: number; type?: string };
  };

  if (json && typeof json === "object" && "error" in json && json.error) {
    const quota =
      json.error.code === 4 || /quota|limit/i.test(json.error.message ?? "");
    if (quota && attempt < 4) {
      // Back off past the window, then retry rather than dropping the track.
      await sleep(1_200 * (attempt + 1));
      return get<T>(path, attempt + 1);
    }
    throw new Error(`Deezer error on ${path}: ${json.error.message ?? "unknown"}`);
  }

  cache.set(path, { at: Date.now(), value: json });
  return json;
}

/**
 * Run `fn` over `items` with bounded concurrency. A single failed lookup must
 * not sink the whole search, but failures are counted via `onError` so the
 * caller can report them instead of silently returning a short list.
 */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  onError?: (err: unknown, item: T) => void,
): Promise<R[]> {
  const out: R[] = [];
  let cursor = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      try {
        out.push(await fn(items[i]));
      } catch (err) {
        onError?.(err, items[i]);
      }
    }
  });

  await Promise.all(workers);
  return out;
}

interface RawTrack {
  id: number;
  title: string;
  title_short?: string;
  duration: number;
  rank: number;
  bpm?: number;
  preview?: string;
  link?: string;
  artist?: { id: number; name: string };
  album?: { id: number; title: string; cover_medium?: string; cover_big?: string };
}

function toTrack(t: RawTrack): DeezerTrack {
  return {
    id: t.id,
    title: t.title_short || t.title,
    artist: t.artist?.name ?? "Unknown",
    artistId: t.artist?.id ?? 0,
    albumId: t.album?.id ?? 0,
    albumTitle: t.album?.title ?? "",
    cover: t.album?.cover_medium ?? t.album?.cover_big ?? null,
    preview: t.preview || null,
    bpm: typeof t.bpm === "number" && t.bpm > 0 ? Math.round(t.bpm * 10) / 10 : 0,
    duration: t.duration,
    rank: t.rank ?? 0,
    link: t.link ?? `https://www.deezer.com/track/${t.id}`,
  };
}

/**
 * Collapse re-releases, remasters and compilation copies of the same
 * recording. Deezer returns each album's copy separately, so a plain search
 * for a well-known track is mostly the same song eight times over.
 */
export function trackDedupeKey(t: DeezerTrack): string {
  const title = t.title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/feat\.?.*$/, "")
    .replace(/[^a-z0-9]/g, "");
  return `${t.artistId}:${title}`;
}

export function dedupeTracks(tracks: DeezerTrack[]): DeezerTrack[] {
  const best = new Map<string, DeezerTrack>();
  for (const t of tracks) {
    const k = trackDedupeKey(t);
    const existing = best.get(k);
    // Keep the most popular copy — it's the one with artwork and a preview.
    if (!existing || t.rank > existing.rank) best.set(k, t);
  }
  return [...best.values()];
}

export async function searchTracks(query: string, limit = 10): Promise<DeezerTrack[]> {
  if (!query.trim()) return [];
  // Over-fetch, because deduping collapses most of a popular track's results.
  const data = await get<{ data: RawTrack[] }>(
    `/search/track?q=${encodeURIComponent(query)}&limit=${limit * 4}`,
  );
  const all = (data.data ?? []).map(toTrack);
  return dedupeTracks(all)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit);
}

/**
 * Full track record. The search endpoint omits `bpm`, so a per-track fetch is
 * required to get tempo — this is the single most important call in the app.
 */
export async function getTrack(id: number): Promise<DeezerTrack> {
  const raw = await get<RawTrack>(`/track/${id}`);
  return toTrack(raw);
}

export async function getAlbumGenres(albumId: number): Promise<string[]> {
  if (!albumId) return [];
  const raw = await get<{ genres?: { data?: { name: string }[] } }>(`/album/${albumId}`);
  return (raw.genres?.data ?? []).map((g) => g.name);
}

export async function getRelatedArtists(
  artistId: number,
  limit = 16,
): Promise<Array<{ id: number; name: string }>> {
  if (!artistId) return [];
  const raw = await get<{ data?: Array<{ id: number; name: string }> }>(
    `/artist/${artistId}/related?limit=${limit}`,
  );
  return raw.data ?? [];
}

export async function getArtistTopTracks(artistId: number, limit = 10): Promise<RawTrack[]> {
  const raw = await get<{ data?: RawTrack[] }>(`/artist/${artistId}/top?limit=${limit}`);
  return raw.data ?? [];
}

/** Seed resolution: full track plus its album genres. */
export async function resolveSeed(id: number): Promise<SeedTrack> {
  const track = await getTrack(id);
  const genres = await getAlbumGenres(track.albumId).catch(() => []);
  return { ...track, genres };
}
