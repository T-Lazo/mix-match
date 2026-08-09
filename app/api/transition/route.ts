import { NextResponse } from "next/server";
import { coerceKey, keyRelation, bpmRelation } from "@/lib/camelot";
import { recommendTransition, type EnergyMove, type VocalState } from "@/lib/transitions";

export const runtime = "nodejs";

/**
 * Recompute a transition recipe for an explicit pairing. Used by the detail
 * panel when the energy / vocal toggles change, and usable directly for two
 * tracks typed in by hand.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();

    const fromKey = coerceKey(body.fromKey);
    const toKey = coerceKey(body.toKey);
    const fromBpm = Number(body.fromBpm);
    const toBpm = Number(body.toBpm);

    const key = fromKey && toKey ? keyRelation(fromKey, toKey) : null;
    const bpm =
      Number.isFinite(fromBpm) && Number.isFinite(toBpm) && fromBpm > 0 && toBpm > 0
        ? bpmRelation(fromBpm, toBpm)
        : null;

    const recipe = recommendTransition({
      key,
      bpm,
      energy: (body.energy as EnergyMove) ?? "unknown",
      outgoingVocal: (body.outgoingVocal as VocalState) ?? "unknown",
      incomingVocal: (body.incomingVocal as VocalState) ?? "unknown",
    });

    return NextResponse.json({ recipe, key, bpm });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bad request" },
      { status: 400 },
    );
  }
}
