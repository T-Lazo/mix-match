import { NextResponse } from "next/server";
import { getTrack } from "@/lib/deezer";
import { analyzeTrack, flushCache } from "@/lib/analyze";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Analyse a single track's preview for key (and tempo when Deezer lacks one).
 *
 * Used by the UI to fill in a candidate on demand, and useful on its own for
 * checking a track before committing to a mix. Errors are returned verbatim
 * rather than swallowed, so a broken ffmpeg or WASM load is diagnosable.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = Number(params.get("id"));

  if (!id || Number.isNaN(id)) {
    return NextResponse.json({ error: "A numeric track id is required." }, { status: 400 });
  }

  try {
    const track = await getTrack(id);
    if (!track.preview) {
      return NextResponse.json(
        { error: "Deezer has no preview for this track, so it cannot be analysed." },
        { status: 422 },
      );
    }

    const analysis = await analyzeTrack(track.id, track.preview, track.bpm === 0);
    await flushCache();

    return NextResponse.json({
      track,
      analysis,
      bpm: analysis?.bpm ?? track.bpm,
    });
  } catch (err) {
    console.error("[analyze] failed:", err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Analysis failed",
        name: err instanceof Error ? err.name : undefined,
        stack: err instanceof Error ? err.stack?.split("\n").slice(0, 6) : undefined,
      },
      { status: 500 },
    );
  }
}
