/**
 * Prototype: can we recover key + BPM from a Deezer preview locally?
 * Ground truth from Spotify's own transition editor:
 *   Memories (feat. Kid Cudi) — David Guetta : 130 BPM, 3A (Bb minor)
 *   Sexy Bitch (feat. Akon)   — David Guetta : 130 BPM, 10B (D major)
 */
import { spawn } from "node:child_process";
import pkg from "essentia.js";

console.log("essentia.js exports:", Object.keys(pkg).join(", "));

const { Essentia, EssentiaWASM } = pkg;
const essentia = new Essentia(EssentiaWASM.EssentiaWASM ?? EssentiaWASM);
console.log("essentia version:", essentia.version);

const SR = 44100;

async function decode(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`preview fetch ${res.status}`);
  const mp3 = Buffer.from(await res.arrayBuffer());

  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", [
      "-hide_banner", "-loglevel", "error",
      "-i", "pipe:0",
      "-f", "f32le", "-acodec", "pcm_f32le",
      "-ac", "1", "-ar", String(SR),
      "pipe:1",
    ]);
    const chunks = [];
    ff.stdout.on("data", (c) => chunks.push(c));
    ff.stderr.on("data", (c) => process.stderr.write(c));
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg exited ${code}`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4));
    });
    ff.stdin.on("error", () => {});
    ff.stdin.end(mp3);
  });
}

async function analyse(deezerId, label) {
  const track = await (await fetch(`https://api.deezer.com/track/${deezerId}`)).json();
  const pcm = await decode(track.preview);
  console.log(`\n=== ${label} ===`);
  console.log(`deezer bpm field: ${track.bpm} | samples: ${pcm.length} (${(pcm.length / SR).toFixed(1)}s)`);

  const vec = essentia.arrayToVector(pcm);

  const t0 = Date.now();
  const key = essentia.KeyExtractor(vec, true, 4096, 4096, 12, 3500, 60, 25, 0.2, "bgate", SR);
  console.log(`KEY -> ${key.key} ${key.scale}  (strength ${key.strength?.toFixed(3)})  [${Date.now() - t0}ms]`);

  const t1 = Date.now();
  try {
    const bpm = essentia.PercivalBpmEstimator(vec, 1024, 2048, 128, 128, 210, 50, SR);
    console.log(`BPM (Percival) -> ${bpm.bpm?.toFixed(2)}  [${Date.now() - t1}ms]`);
  } catch (e) {
    console.log("PercivalBpmEstimator failed:", e.message);
  }

  const t2 = Date.now();
  try {
    const r = essentia.RhythmExtractor2013(vec, 208, "multifeature", 40);
    console.log(`BPM (Rhythm2013) -> ${r.bpm?.toFixed(2)} (conf ${r.confidence?.toFixed(2)})  [${Date.now() - t2}ms]`);
  } catch (e) {
    console.log("RhythmExtractor2013 failed:", e.message);
  }

  vec.delete?.();
}

await analyse(5400243, "Memories — expect 130 BPM / Bb minor (3A)");

// Second ground-truth track, resolved by search.
const s = await (
  await fetch("https://api.deezer.com/search/track?q=" + encodeURIComponent('Sexy Bitch David Guetta Akon') + "&limit=1")
).json();
if (s.data?.[0]) {
  await analyse(s.data[0].id, "Sexy Bitch — expect 130 BPM / D major (10B)");
}
