"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import type { Candidate } from "@/lib/match";
import { Pressable } from "./Pressable";
import { SPRING_SHEET, SPRING_UI, FADE_ONLY } from "@/lib/motion";

interface Props {
  candidate: Candidate;
  expanded: boolean;
  onToggle: () => void;
  onPreview: () => void;
  playing: boolean;
  onSeed: () => void;
  onAnalyze: () => Promise<void>;
}

const VERDICT_COLOR: Record<string, string> = {
  perfect: "var(--good)",
  strong: "var(--good)",
  workable: "var(--ok)",
  risky: "var(--warn)",
  avoid: "var(--bad)",
};

const CHANNELS = [
  ["Volume", "volume", "var(--ch-volume)"],
  ["EQ", "eq", "var(--ch-eq)"],
  ["Filter", "filter", "var(--ch-filter)"],
  ["Effects", "effects", "var(--ch-fx)"],
] as const;

export function CandidateRow({
  candidate: c,
  expanded,
  onToggle,
  onPreview,
  playing,
  onSeed,
  onAnalyze,
}: Props) {
  const reduced = useReducedMotion();
  const [analyzing, setAnalyzing] = useState(false);
  const colour = VERDICT_COLOR[c.verdict] ?? "var(--text-tertiary)";

  async function analyze() {
    setAnalyzing(true);
    try {
      await onAnalyze();
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <motion.article layout={!reduced} transition={SPRING_UI} className="card overflow-hidden">
      <Pressable
        onClick={onToggle}
        scale={0.99}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 p-3 text-left"
      >
        {/* score */}
        <span className="relative grid h-10 w-10 shrink-0 place-items-center">
          <svg viewBox="0 0 36 36" className="absolute inset-0 h-full w-full -rotate-90">
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--surface-sunken)" strokeWidth="3" />
            <motion.circle
              cx="18" cy="18" r="15.5" fill="none"
              stroke={colour} strokeWidth="3" strokeLinecap="round"
              initial={false}
              animate={{ pathLength: c.score / 100 }}
              transition={reduced ? FADE_ONLY : SPRING_UI}
            />
          </svg>
          <span className="t-caption tnum font-semibold" style={{ color: "var(--text)" }}>
            {c.score}
          </span>
        </span>

        {c.track.cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.track.cover} alt="" className="h-11 w-11 shrink-0 rounded-lg" />
        )}

        <span className="min-w-0 flex-1">
          <span className="t-body block truncate font-medium">{c.track.title}</span>
          <span className="t-caption block truncate">{c.track.artist}</span>
        </span>

        <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
          <Chip>{c.track.bpm} BPM</Chip>
          {c.camelot ? <Chip accent>{c.camelot}</Chip> : null}
        </span>

        <motion.span
          aria-hidden
          animate={{ rotate: expanded ? 90 : 0 }}
          transition={reduced ? FADE_ONLY : SPRING_UI}
          className="t-caption shrink-0 pl-1"
        >
          ›
        </motion.span>
      </Pressable>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="detail"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduced ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduced ? FADE_ONLY : SPRING_SHEET}
            // Expands downward out of the row it belongs to.
            style={{ overflow: "hidden", transformOrigin: "top" }}
          >
            <div
              className="space-y-4 px-3 pb-3"
              style={{ borderTop: "1px solid var(--hairline)", paddingTop: "0.875rem" }}
            >
              {/* why it does or doesn't work */}
              <div className="grid gap-2 sm:grid-cols-2">
                {c.bpmRelation && (
                  <Reason title={`Tempo · ${c.bpmRelation.label}`} body={c.bpmRelation.blurb} />
                )}
                {c.keyRelation ? (
                  <Reason title={`Key · ${c.keyRelation.label}`} body={c.keyRelation.blurb} />
                ) : (
                  <div
                    className="rounded-xl p-3"
                    style={{ border: "1px dashed var(--separator)" }}
                  >
                    <div className="t-micro">Key · not analysed</div>
                    <p className="t-caption mt-1">
                      Analyse the preview to get a harmonic verdict for this pairing.
                    </p>
                    <Pressable
                      onClick={analyze}
                      disabled={analyzing}
                      className="t-caption mt-2 rounded-full px-3 py-1.5"
                      style={{ background: "var(--surface-sunken)", color: "var(--text)" }}
                    >
                      {analyzing ? "Analysing…" : "Analyse now"}
                    </Pressable>
                  </div>
                )}
              </div>

              {/* the recipe */}
              <div>
                <div className="t-micro mb-2">
                  Set in Spotify · {c.transition.bars} bars · nearest preset{" "}
                  {c.transition.nearestPreset}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {CHANNELS.map(([label, field, tint]) => (
                    <div
                      key={label}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2.5"
                      style={{ background: "var(--surface-sunken)" }}
                    >
                      <span
                        className="h-4 w-1 shrink-0 rounded-full"
                        style={{ background: tint }}
                      />
                      <span className="t-caption">{label}</span>
                      <span className="t-caption ml-auto text-right font-medium" style={{ color: "var(--text)" }}>
                        {c.transition[field]}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* reasoning */}
              <ul className="space-y-2">
                {c.transition.rationale.map((r, i) => (
                  <li key={i} className="t-caption flex gap-2">
                    <span
                      className="mt-1.5 h-1 w-1 shrink-0 rounded-full"
                      style={{ background: "var(--text-tertiary)" }}
                    />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>

              {c.transition.warnings.length > 0 && (
                <ul
                  className="space-y-1.5 rounded-xl p-3"
                  style={{ background: "color-mix(in srgb, var(--warn) 12%, transparent)" }}
                >
                  {c.transition.warnings.map((w, i) => (
                    <li key={i} className="t-caption" style={{ color: "var(--text)" }}>
                      {w}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap gap-2">
                {c.track.preview && (
                  <Pressable
                    onClick={onPreview}
                    className="t-caption rounded-full px-3.5 py-1.5"
                    style={{ background: "var(--surface-sunken)", color: "var(--text)" }}
                  >
                    {playing ? "Stop" : "Preview"}
                  </Pressable>
                )}
                <Pressable
                  onClick={onSeed}
                  className="t-caption rounded-full px-3.5 py-1.5 font-medium"
                  style={{ background: "var(--accent)", color: "#fff" }}
                >
                  Mix out of this next
                </Pressable>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

function Chip({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <span
      className="t-caption tnum rounded-md px-2 py-0.5"
      style={{
        background: accent
          ? "color-mix(in srgb, var(--accent) 16%, transparent)"
          : "var(--surface-sunken)",
        color: accent ? "var(--accent)" : "var(--text-secondary)",
      }}
    >
      {children}
    </span>
  );
}

function Reason({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl p-3" style={{ background: "var(--surface-sunken)" }}>
      <div className="t-micro">{title}</div>
      <p className="t-caption mt-1">{body}</p>
    </div>
  );
}
