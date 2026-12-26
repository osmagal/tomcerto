import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("user_song_analyses")
    .select(
      "id, recommended_key, custom_key, capo_fret, capo_chord_shape, created_at, songs_cache(normalized_artist, normalized_title, detected_key)"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return NextResponse.json({ detail: error.message }, { status: 500 });
  return NextResponse.json({ items: data || [] });
}
