"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import type { Candidate, MatchResult } from "@/lib/match";
import type { DeezerTrack } from "@/lib/deezer";
import { Pressable } from "@/components/Pressable";
import { TempoSlider } from "@/components/TempoSlider";
import { CandidateRow } from "@/components/CandidateRow";
import { SPRING_SHEET, SPRING_UI, FADE_ONLY } from "@/lib/motion";

export default function Page() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DeezerTrack[]>([]);
  const [searching, setSearching] = useState(false);

  const [seedKey, setSeedKey] = useState("");
  const [tolerance, setTolerance] = useState(6);
  const [deepScan, setDeepScan] = useState(false);

  const [match, setMatch] = useState<MatchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const reduced = useReducedMotion();

  /* ------------------------------------------------------------- search */
  useEffect(() => {
    // Clearing is handled by the field's own change handler; doing it here
    // would set state synchronously inside an effect and cascade renders.
    if (!query.trim()) return;

    // Debounce is on the network call only — the field itself never lags.
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const j = await r.json();
        setResults(j.tracks ?? []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const runMatch = useCallback(
    async (id: number) => {
      setBusy(true);
      setError(null);
      setExpanded(null);
      setResults([]);
      setQuery("");
      try {
        const params = new URLSearchParams({ id: String(id), tolerance: String(tolerance) });
        if (seedKey.trim()) params.set("key", seedKey.trim());
        if (deepScan) params.set("deepScan", "1");

        const r = await fetch(`/api/matches?${params}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Matching failed");
        setMatch(j);
        setSeedKey("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong");
      } finally {
        setBusy(false);
      }
    },
    [tolerance, seedKey, deepScan],
  );

  /* ------------------------------------------------------------ preview */
  const togglePreview = useCallback((track: { id: number; preview: string | null }) => {
    if (!track.preview) return;
    if (playing === track.id) {
      audioRef.current?.pause();
      setPlaying(null);
      return;
    }
    audioRef.current?.pause();
    const a = new Audio(track.preview);
    a.volume = 0.7;
    void a.play().catch(() => {});
    a.onended = () => setPlaying(null);
    audioRef.current = a;
    setPlaying(track.id);
  }, [playing]);

  useEffect(() => () => audioRef.current?.pause(), []);

  /* --------------------------------------------- analyse one on demand */
  const analyzeCandidate = useCallback(
    async (c: Candidate) => {
      if (!match) return;
      const r = await fetch(`/api/analyze?id=${c.track.id}`);
      const j = await r.json();
      if (!r.ok || !j.analysis?.camelot) return;

      const t = await fetch("/api/transition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromKey: match.seed.camelot,
          toKey: j.analysis.camelot,
          fromBpm: match.seed.bpm,
          toBpm: j.bpm ?? c.track.bpm,
        }),
      });
      const tj = await t.json();

      setMatch((prev) =>
        prev
          ? {
              ...prev,
              candidates: prev.candidates.map((x) =>
                x.track.id === c.track.id
                  ? {
                      ...x,
                      camelot: j.analysis.camelot,
                      keyName: j.analysis.keyName,
                      keyStrength: j.analysis.keyStrength,
                      keyRelation: tj.key
                        ? { label: tj.key.label, blurb: tj.key.blurb, score: tj.key.score }
                        : x.keyRelation,
                      transition: tj.recipe ?? x.transition,
                    }
                  : x,
              ),
            }
          : prev,
      );
    },
    [match],
  );

  const seed = match?.seed;

  return (
    <main className="min-h-screen" style={{ background: "var(--bg)" }}>
      {/* Translucent chrome — content scrolls underneath it. */}
      <header
        className="material-chrome sticky top-0 z-30"
        style={{ borderBottom: "1px solid var(--hairline)" }}
      >
        <div className="mx-auto max-w-3xl px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <h1 className="t-display">Mixmatch</h1>
            {busy && (
              <motion.span
                className="t-caption"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={FADE_ONLY}
              >
                Analysing…
              </motion.span>
            )}
          </div>

          <div className="relative mt-2.5">
            <input
              value={query}
              onChange={(e) => {
                const v = e.target.value;
                setQuery(v);
                if (!v.trim()) setResults([]);
              }}
              placeholder="Search a track to mix out of"
              aria-label="Search a track to mix out of"
              className="focus-ring t-body w-full rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "var(--surface-sunken)", color: "var(--text)" }}
            />
            {searching && (
              <span className="t-caption absolute right-3.5 top-1/2 -translate-y-1/2">
                …
              </span>
            )}

            {/* Anchored to the field it came from, and it leaves the same way. */}
            <AnimatePresence>
              {results.length > 0 && (
                <motion.ul
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.985 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.985 }}
                  transition={reduced ? FADE_ONLY : SPRING_SHEET}
                  style={{ transformOrigin: "top center" }}
                  className="material-sheet absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-2xl"
                >
                  {results.map((t) => (
                    <li key={t.id} style={{ borderBottom: "1px solid var(--hairline)" }}>
                      <Pressable
                        onClick={() => runMatch(t.id)}
                        disabled={busy}
                        scale={0.99}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
                      >
                        {t.cover && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={t.cover} alt="" className="h-10 w-10 rounded-lg" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="t-body block truncate">{t.title}</span>
                          <span className="t-caption block truncate">{t.artist}</span>
                        </span>
                        {t.bpm > 0 && <span className="t-caption tnum">{t.bpm}</span>}
                      </Pressable>
                    </li>
                  ))}
                </motion.ul>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 pb-24 pt-4">
        {/* controls */}
        <section className="card mb-4 grid gap-4 p-4 sm:grid-cols-2">
          <TempoSlider
            value={tolerance}
            onChange={setTolerance}
            label="Tempo window"
            hint="Past ±6% the pitch shift starts to colour vocals."
          />

          <div>
            <label className="t-micro block" htmlFor="seedkey">
              Seed key — optional
            </label>
            <input
              id="seedkey"
              value={seedKey}
              onChange={(e) => setSeedKey(e.target.value)}
              placeholder="e.g. 3A"
              className="focus-ring t-body mt-2 w-full rounded-[10px] px-3 py-1.5 outline-none"
              style={{ background: "var(--surface-sunken)", color: "var(--text)" }}
            />
            <p className="t-caption mt-1.5">
              Detected from the audio automatically. Type one to override it.
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 sm:col-span-2">
            <input
              type="checkbox"
              checked={deepScan}
              onChange={(e) => setDeepScan(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
            />
            <span>
              <span className="t-body block font-medium">Deep scan</span>
              <span className="t-caption block">
                Also analyse tracks Deezer has no tempo for. Finds noticeably more
                matches, takes longer.
              </span>
            </span>
          </label>
        </section>

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={reduced ? FADE_ONLY : SPRING_UI}
              className="t-body mb-4 rounded-xl p-3"
              style={{
                background: "color-mix(in srgb, var(--bad) 12%, transparent)",
                color: "var(--text)",
              }}
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        {/* seed */}
        <AnimatePresence mode="popLayout">
          {seed && (
            <motion.section
              key={seed.id}
              layout={!reduced}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
              transition={reduced ? FADE_ONLY : SPRING_UI}
              className="card mb-4 p-4"
            >
              <div className="flex items-center gap-3.5">
                {seed.cover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={seed.cover} alt="" className="h-16 w-16 rounded-xl" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="t-micro">Mixing out of</div>
                  <div className="t-title truncate">{seed.title}</div>
                  <div className="t-caption truncate">{seed.artist}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {seed.bpm > 0 && (
                      <span
                        className="t-caption tnum rounded-md px-2 py-0.5"
                        style={{ background: "var(--surface-sunken)" }}
                      >
                        {seed.bpm} BPM
                      </span>
                    )}
                    {seed.camelot && (
                      <span
                        className="t-caption rounded-md px-2 py-0.5 font-medium"
                        style={{
                          background: "color-mix(in srgb, var(--accent) 16%, transparent)",
                          color: "var(--accent)",
                        }}
                      >
                        {seed.camelot}
                        {seed.keyName ? ` · ${seed.keyName}` : ""}
                      </span>
                    )}
                    {seed.genres.map((g) => (
                      <span
                        key={g}
                        className="t-caption rounded-md px-2 py-0.5"
                        style={{ background: "var(--surface-sunken)" }}
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                </div>
                {seed.preview && (
                  <Pressable
                    onClick={() => togglePreview(seed)}
                    className="t-caption shrink-0 rounded-full px-3.5 py-1.5"
                    style={{ background: "var(--surface-sunken)", color: "var(--text)" }}
                  >
                    {playing === seed.id ? "Stop" : "Play"}
                  </Pressable>
                )}
              </div>

              {match.diagnostics.notes.length > 0 && (
                <ul
                  className="mt-3 space-y-1 pt-3"
                  style={{ borderTop: "1px solid var(--hairline)" }}
                >
                  {match.diagnostics.notes.map((n, i) => (
                    <li key={i} className="t-caption">
                      {n}
                    </li>
                  ))}
                </ul>
              )}

              <p
                className="t-caption mt-3 pt-3"
                style={{ borderTop: "1px solid var(--hairline)", color: "var(--text-tertiary)" }}
              >
                {match.diagnostics.artistsWalked} related artists ·{" "}
                {match.diagnostics.tracksInspected} tracks ·{" "}
                {match.diagnostics.keysAnalysed} keys analysed
                {match.diagnostics.tempoRecovered > 0 &&
                  ` · ${match.diagnostics.tempoRecovered} tempos recovered`}{" "}
                · {(match.diagnostics.elapsedMs / 1000).toFixed(1)}s
              </p>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Work in progress needs a shape, not an empty page. */}
        {busy && <SkeletonList reduced={!!reduced} />}

        {/* candidates */}
        {match && !busy && (
          <LayoutGroup>
            <div className="space-y-2">
              {match.candidates.length === 0 && (
                <p className="card t-body p-6 text-center" style={{ color: "var(--text-secondary)" }}>
                  Nothing landed inside ±{tolerance}%. Widen the tempo window, or turn on
                  Deep scan.
                </p>
              )}

              {match.candidates.map((c) => (
                <CandidateRow
                  key={c.track.id}
                  candidate={c}
                  expanded={expanded === c.track.id}
                  onToggle={() =>
                    setExpanded(expanded === c.track.id ? null : c.track.id)
                  }
                  onPreview={() => togglePreview(c.track)}
                  playing={playing === c.track.id}
                  onSeed={() => runMatch(c.track.id)}
                  onAnalyze={() => analyzeCandidate(c)}
                />
              ))}
            </div>
          </LayoutGroup>
        )}

        {!match && !busy && (

          <div className="card p-8 text-center">
            <p className="t-title">Start with a track</p>
            <p className="t-caption mx-auto mt-1.5 max-w-sm">
              Mixmatch reads its tempo and key from the audio, then finds tracks in the
              same lane you can actually mix into — and tells you which transition
              settings to use.
            </p>
          </div>
        )}

        <footer className="t-caption mt-10 text-center" style={{ color: "var(--text-tertiary)" }}>
          Catalogue and previews from Deezer. Key and tempo analysed locally with
          Essentia.
        </footer>
      </div>
    </main>
  );
}

/**
 * Placeholder rows while the discovery walk runs.
 *
 * Analysis takes tens of seconds — it downloads and decodes a preview per
 * track — so the wait needs a shape and a status, not a blank page. The
 * pulse is suppressed under reduced motion, where a static placeholder still
 * communicates "working" without the oscillation.
 */
function SkeletonList({ reduced }: { reduced: boolean }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-live="polite">
      <p className="t-caption mb-3 text-center">
        Walking related artists, then reading tempo and key from each preview…
      </p>
      {Array.from({ length: 5 }).map((_, i) => (
        <motion.div
          key={i}
          className="card flex items-center gap-3 p-3"
          initial={{ opacity: reduced ? 0.6 : 0.45 }}
          animate={reduced ? { opacity: 0.6 } : { opacity: [0.45, 0.75, 0.45] }}
          transition={
            reduced
              ? FADE_ONLY
              : { duration: 1.6, repeat: Infinity, ease: "easeInOut", delay: i * 0.08 }
          }
        >
          <div
            className="h-10 w-10 shrink-0 rounded-full"
            style={{ background: "var(--surface-sunken)" }}
          />
          <div
            className="h-11 w-11 shrink-0 rounded-lg"
            style={{ background: "var(--surface-sunken)" }}
          />
          <div className="flex-1 space-y-2">
            <div
              className="h-3 rounded"
              style={{ background: "var(--surface-sunken)", width: `${55 + ((i * 13) % 30)}%` }}
            />
            <div
              className="h-2.5 w-24 rounded"
              style={{ background: "var(--surface-sunken)" }}
            />
          </div>
        </motion.div>
      ))}
    </div>
  );
}
