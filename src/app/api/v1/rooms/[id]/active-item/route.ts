import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CifraClubLinkBuilder, suggestCapo } from "@/lib/music-theory";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });
  const { id: roomId } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = z.object({ analysis_id: z.string().uuid(), notes: z.string().max(300).optional() }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ detail: "Payload inválido" }, { status: 422 });

  const admin = getSupabaseAdmin();
  const { data: room } = await admin
    .from("rehearsal_rooms")
    .select("*")
    .eq("id", roomId)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (!room) return NextResponse.json({ detail: "Sala não encontrada" }, { status: 404 });

  const { data: existingItems } = await admin.from("rehearsal_room_items").select("position").eq("room_id", roomId);
  const nextPos = (existingItems || []).reduce((max, it) => Math.max(max, it.position), 0) + 1;

  const { data: item, error } = await admin
    .from("rehearsal_room_items")
    .insert({
      room_id: roomId,
      analysis_id: parsed.data.analysis_id,
      position: nextPos,
      notes: parsed.data.notes || null,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ detail: error.message }, { status: 500 });

  if (!room.active_item_id) {
    await admin.from("rehearsal_rooms").update({ active_item_id: item.id }).eq("id", roomId);
  }
  return NextResponse.json(item, { status: 201 });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });
  const { id: roomId } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = z
    .object({ active_item_id: z.string().uuid(), override_key: z.string().max(6).optional() })
    .safeParse(body);
  if (!parsed.success) return NextResponse.json({ detail: "Payload inválido" }, { status: 422 });

  const admin = getSupabaseAdmin();
  const { data: room } = await admin
    .from("rehearsal_rooms")
    .select("*")
    .eq("id", roomId)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (!room) return NextResponse.json({ detail: "Sala não encontrada" }, { status: 404 });

  const { data: item } = await admin
    .from("rehearsal_room_items")
    .select("*")
    .eq("id", parsed.data.active_item_id)
    .eq("room_id", roomId)
    .maybeSingle();
  if (!item) return NextResponse.json({ detail: "Item não encontrado" }, { status: 404 });

  if (parsed.data.override_key) {
    const { data: analysis } = await admin
      .from("user_song_analyses")
      .select("song_id")
      .eq("id", item.analysis_id)
      .single();
    if (analysis) {
      const { data: song } = await admin.from("songs_cache").select("cifraclub_url").eq("id", analysis.song_id).single();
      const capo = suggestCapo(parsed.data.override_key, "guitar");
      const newUrl = CifraClubLinkBuilder.buildUrl(song?.cifraclub_url, parsed.data.override_key, "guitar");
      await admin
        .from("user_song_analyses")
        .update({
          custom_key: parsed.data.override_key,
          capo_fret: capo ? capo.fret : 0,
          capo_chord_shape: capo ? capo.chord_shape : null,
          generated_cifraclub_url: newUrl,
        })
        .eq("id", item.analysis_id);
    }
  }

  const { data: updated } = await admin
    .from("rehearsal_rooms")
    .update({ active_item_id: parsed.data.active_item_id })
    .eq("id", roomId)
    .select()
    .single();

  return NextResponse.json(updated);
}
