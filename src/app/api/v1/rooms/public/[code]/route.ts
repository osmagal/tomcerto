import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export async function GET(_req: NextRequest, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const admin = getSupabaseAdmin();

  const { data: room } = await admin
    .from("rehearsal_rooms")
    .select("*")
    .eq("share_code", code.toUpperCase())
    .maybeSingle();

  if (!room) return NextResponse.json({ detail: "Sala de ensaio não encontrada" }, { status: 404 });

  const { data: items } = await admin
    .from("rehearsal_room_items")
    .select(
      "id, position, notes, analysis_id, user_song_analyses(id, recommended_key, custom_key, capo_fret, capo_chord_shape, generated_cifraclub_url, songs_cache(normalized_artist, normalized_title, detected_key))"
    )
    .eq("room_id", room.id)
    .order("position", { ascending: true });

  return NextResponse.json({ room, items: items || [] });
}
