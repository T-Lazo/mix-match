import { NextResponse } from "next/server";
import { findMatches } from "@/lib/match";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The discovery walk makes many upstream calls; allow it room.
export const maxDuration = 120;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = Number(params.get("id"));

  if (!id || Number.isNaN(id)) {
    return NextResponse.json({ error: "A numeric track id is required." }, { status: 400 });
  }

  const tolerance = Number(params.get("tolerance") ?? 6);
  const bpm = Number(params.get("bpm"));

  try {
    const result = await findMatches(id, {
      tolerance: Number.isFinite(tolerance) ? Math.min(Math.max(tolerance, 0), 20) : 6,
      seedKeyOverride: params.get("key"),
      seedBpmOverride: Number.isFinite(bpm) && bpm > 0 ? bpm : null,
      deepScan: params.get("deepScan") === "1",
      artistBreadth: Number(params.get("breadth") ?? 16),
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Matching failed" },
      { status: 502 },
    );
  }
}
