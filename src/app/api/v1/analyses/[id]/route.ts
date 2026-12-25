import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  buildWhatsappShareText,
  CifraClubLinkBuilder,
  computeSemitoneShift,
  findDangerZones,
  suggestCapo,
} from "@/lib/music-theory";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";
import { validateCifraClubUrl } from "@/lib/youtube";

const patchSchema = z.object({
  custom_key: z.string().min(1).max(6).optional(),
  cifraclub_url_override: z.string().max(500).optional(),
  preferred_instrument: z.enum(["guitar", "keyboard", "bass", "ukulele"]).optional(),
  allow_capo: z.boolean().default(true),
  analysis_mode: z.enum(["profile_match", "live_acapella"]).optional(),
});

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ detail: "Payload inválido" }, { status: 422 });
  }

  const admin = getSupabaseAdmin();
  const { data: analysis } = await admin
    .from("user_song_analyses")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!analysis) return NextResponse.json({ detail: "Análise não encontrada" }, { status: 404 });

  const { data: song } = await admin.from("songs_cache").select("*").eq("id", analysis.song_id).single();
  const { data: profile } = await admin.from("vocal_profiles").select("*").eq("user_id", user.id).maybeSingle();

  const targetKey = parsed.data.custom_key || analysis.custom_key || analysis.recommended_key;
  let shift: number;
  try {
    shift = computeSemitoneShift(song.detected_key, targetKey);
  } catch (err: unknown) {
    return NextResponse.json({ detail: err instanceof Error ? err.message : "Tom inválido" }, { status: 422 });
  }

  let overrideUrl: string | undefined;
  if (parsed.data.cifraclub_url_override) {
    try {
      overrideUrl = validateCifraClubUrl(parsed.data.cifraclub_url_override);
    } catch (err: unknown) {
      return NextResponse.json({ detail: err instanceof Error ? err.message : "URL inválida" }, { status: 422 });
    }
  }

  const instrument = parsed.data.preferred_instrument || profile?.preferred_instrument || "guitar";
  const capo = parsed.data.allow_capo ? suggestCapo(targetKey, instrument) : null;
  const dangerZones = profile
    ? findDangerZones(
        song.melody_contour || [],
        shift,
        profile.min_midi,
        profile.max_midi,
        profile.comfort_min_midi,
        profile.comfort_max_midi
      )
    : [];
  const cifraclubUrl = CifraClubLinkBuilder.buildUrl(overrideUrl || song.cifraclub_url, targetKey, instrument);
  const whatsappText = buildWhatsappShareText({
    title: song.normalized_title,
    artist: song.normalized_artist,
    originalKey: song.detected_key,
    recommendedKey: targetKey,
    semitoneShift: shift,
    capoSuggestion: capo,
    cifraclubUrl,
  });

  await admin
    .from("user_song_analyses")
    .update({
      custom_key: targetKey,
      semitone_shift: shift,
      capo_fret: capo ? capo.fret : 0,
      capo_chord_shape: capo ? capo.chord_shape : null,
      danger_zones: dangerZones,
      generated_cifraclub_url: cifraclubUrl,
      ...(parsed.data.analysis_mode ? { analysis_mode: parsed.data.analysis_mode } : {}),
    })
    .eq("id", id);

  return NextResponse.json({
    analysis_id: id,
    recommendation: {
      recommended_key: targetKey,
      semitone_shift: shift,
      comfort_score: analysis.comfort_score,
      capo_suggestion: capo,
      danger_zones: dangerZones,
      cifraclub_url: cifraclubUrl,
      whatsapp_share_text: whatsappText,
    },
  });
}
