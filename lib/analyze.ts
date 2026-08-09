/**
 * Local audio analysis — musical key and tempo, computed from Deezer's 30s
 * preview instead of asked of an API.
 *
 * Pipeline: preview MP3 -> ffmpeg -> mono 44.1kHz float PCM -> essentia.js
 * (WASM build of the Essentia MIR library) -> key/scale + BPM.
 *
 * Validated against Spotify's own analysis:
 *   Memories (Guetta)   -> Bb minor / 130.01 BPM  (Spotify: 3A, 130)
 *   Sexy Bitch (Guetta) -> D major  / 130.01 BPM  (Spotify: 10B, 130)
 *
 * Cost: key extraction ~50ms, BPM ~400ms. Tempo estimation is therefore only
 * run when Deezer has no tempo of its own.
 */

import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { coerceKey, formatCamelot } from "./camelot";

const SAMPLE_RATE = 44100;
const CACHE_PATH = path.join(process.cwd(), ".cache", "analysis.json");

export interface Analysis {
  camelot: string | null;
  keyName: string | null;
  /** Essentia's confidence in the key estimate, 0-1. */
  keyStrength: number | null;
  bpm: number | null;
  source: "local-analysis";
}

/* --------------------------------------------------------------- essentia */

type EssentiaInstance = {
  version: string;
  arrayToVector: (a: Float32Array) => { delete?: () => void };
  KeyExtractor: (...args: unknown[]) => { key: string; scale: string; strength: number };
  PercivalBpmEstimator: (...args: unknown[]) => { bpm: number };
};

let essentiaPromise: Promise<EssentiaInstance> | null = null;

async function getEssentia(): Promise<EssentiaInstance> {
  if (!essentiaPromise) {
    essentiaPromise = (async () => {
      const mod = await import("essentia.js");
      const pkg = (mod as unknown as { default?: Record<string, unknown> }).default ?? mod;
      const { Essentia, EssentiaWASM } = pkg as {
        Essentia: new (wasm: unknown) => EssentiaInstance;
        EssentiaWASM: { EssentiaWASM?: unknown };
      };
      return new Essentia(EssentiaWASM.EssentiaWASM ?? EssentiaWASM);
    })();
  }
  return essentiaPromise;
}

/* ------------------------------------------------------------------ cache */

type CacheShape = Record<string, Analysis>;
let cache: CacheShape | null = null;
let cacheDirty = false;

async function loadCache(): Promise<CacheShape> {
  if (cache) return cache;
  try {
    cache = JSON.parse(await readFile(CACHE_PATH, "utf8")) as CacheShape;
  } catch {
    cache = {};
  }
  return cache;
}

/** Analysis is deterministic, so results are persisted across restarts. */
export async function flushCache(): Promise<void> {
  if (!cacheDirty || !cache) return;
  try {
    await mkdir(path.dirname(CACHE_PATH), { recursive: true });
    await writeFile(CACHE_PATH, JSON.stringify(cache), "utf8");
    cacheDirty = false;
  } catch {
    // A failed cache write must never break a request.
  }
}

/* ----------------------------------------------------------------- decode */

export class FfmpegMissingError extends Error {
  constructor() {
    super(
      "ffmpeg is not installed or not on PATH. Install it with `brew install ffmpeg` to enable local key detection.",
    );
    this.name = "FfmpegMissingError";
  }
}

async function decodePreview(url: string): Promise<Float32Array> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Preview download failed (${res.status})`);
  const mp3 = Buffer.from(await res.arrayBuffer());

  return new Promise<Float32Array>((resolve, reject) => {
    const ff = spawn("ffmpeg", [
      "-hide_banner", "-loglevel", "error",
      "-i", "pipe:0",
      "-f", "f32le", "-acodec", "pcm_f32le",
      "-ac", "1", "-ar", String(SAMPLE_RATE),
      "pipe:1",
    ]);

    const chunks: Buffer[] = [];
    let stderr = "";

    ff.on("error", (err: NodeJS.ErrnoException) => {
      reject(err.code === "ENOENT" ? new FfmpegMissingError() : err);
    });
    ff.stdout.on("data", (c: Buffer) => chunks.push(c));
    ff.stderr.on("data", (c: Buffer) => {
      stderr += c.toString();
    });
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg failed: ${stderr.slice(0, 200)}`));
      const buf = Buffer.concat(chunks);
      if (buf.length < 4) return reject(new Error("ffmpeg produced no audio"));
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)));
    });

    ff.stdin.on("error", () => {});
    ff.stdin.end(mp3);
  });
}

/* ---------------------------------------------------------------- analyse */

/**
 * Analyse one track's preview.
 *
 * @param needTempo when false, the (comparatively slow) BPM estimator is
 *        skipped because Deezer already supplied a tempo.
 */
export async function analyzeTrack(
  trackId: number,
  previewUrl: string,
  needTempo: boolean,
): Promise<Analysis | null> {
  if (!previewUrl) return null;

  const store = await loadCache();
  const hit = store[String(trackId)];
  if (hit && (!needTempo || hit.bpm != null)) return hit;

  const pcm = await decodePreview(previewUrl);
  const essentia = await getEssentia();
  const vec = essentia.arrayToVector(pcm);

  try {
    const k = essentia.KeyExtractor(
      vec, true, 4096, 4096, 12, 3500, 60, 25, 0.2, "bgate", SAMPLE_RATE,
    );

    const keyName = k?.key && k?.scale ? `${k.key} ${k.scale}` : null;
    const camelot = keyName ? coerceKey(keyName) : null;

    let bpm: number | null = null;
    if (needTempo) {
      try {
        const b = essentia.PercivalBpmEstimator(vec, 1024, 2048, 128, 128, 210, 50, SAMPLE_RATE);
        bpm = b?.bpm && Number.isFinite(b.bpm) ? Math.round(b.bpm * 10) / 10 : null;
      } catch {
        bpm = null;
      }
    }

    const result: Analysis = {
      camelot: camelot ? formatCamelot(camelot) : null,
      keyName,
      keyStrength: typeof k?.strength === "number" ? k.strength : null,
      bpm,
      source: "local-analysis",
    };

    store[String(trackId)] = { ...(hit ?? {}), ...result };
    cacheDirty = true;
    return result;
  } finally {
    vec.delete?.();
  }
}

/** Never-throwing variant for bulk enrichment. */
export async function tryAnalyzeTrack(
  trackId: number,
  previewUrl: string | null,
  needTempo: boolean,
): Promise<Analysis | null> {
  if (!previewUrl) return null;
  try {
    return await analyzeTrack(trackId, previewUrl, needTempo);
  } catch (err) {
    if (err instanceof FfmpegMissingError) throw err;
    return null;
  }
}
