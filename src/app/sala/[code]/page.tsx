import { Music2 } from "lucide-react";
import { RehearsalRoomClient } from "@/components/RehearsalRoomClient";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function PublicSalaPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let initialData: { room: any; items: any[] } | null = null;

  try {
    const admin = getSupabaseAdmin();
    const { data: room } = await admin
      .from("rehearsal_rooms")
      .select("*")
      .eq("share_code", code.toUpperCase())
      .maybeSingle();

    if (room) {
      const { data: items } = await admin
        .from("rehearsal_room_items")
        .select(
          "id, position, notes, analysis_id, user_song_analyses(id, recommended_key, custom_key, capo_fret, capo_chord_shape, generated_cifraclub_url, songs_cache(normalized_artist, normalized_title, detected_key))"
        )
        .eq("room_id", room.id)
        .order("position", { ascending: true });
      initialData = { room, items: items || [] };
    }
  } catch {
    // fallback para carregamento via client
  }

  return (
    <div className="min-h-screen bg-slate-950 p-4 max-w-2xl mx-auto">
      <header className="py-4 flex items-center gap-2 text-emerald-400 font-bold text-lg">
        <Music2 className="w-6 h-6" /> TomCerto · Sala da Banda
      </header>
      <RehearsalRoomClient shareCode={code.toUpperCase()} initialRoomData={initialData} />
    </div>
  );
}
