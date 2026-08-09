/**
 * essentia.js ships no TypeScript declarations. Only the surface this app
 * actually calls is declared here; `lib/analyze.ts` narrows it further.
 */
declare module "essentia.js" {
  export const EssentiaWASM: { EssentiaWASM?: unknown } & Record<string, unknown>;
  export class Essentia {
    constructor(wasm: unknown);
    version: string;
    arrayToVector(array: Float32Array): { delete?: () => void };
    vectorToArray(vector: unknown): Float32Array;
    KeyExtractor(...args: unknown[]): { key: string; scale: string; strength: number };
    PercivalBpmEstimator(...args: unknown[]): { bpm: number };
    RhythmExtractor2013(...args: unknown[]): { bpm: number; confidence: number };
  }
  export const EssentiaModel: Record<string, unknown>;
  export const EssentiaExtractor: Record<string, unknown>;
  export const EssentiaPlot: Record<string, unknown>;
}
