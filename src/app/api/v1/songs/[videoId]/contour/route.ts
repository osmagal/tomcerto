import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  buildWhatsappShareText,
  calculateOptimalTransposition,
  CifraClubLinkBuilder,
  findDangerZones,
  midiToNoteName,
  suggestCapo,
} from "@/lib/music-theory";
import { checkWriteRateLimit } from "@/lib/ratelimit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";

const contourSchema = z
  .object({
    raw_title: z.string().min(1).max(300),
    normalized_artist: z.string().min(1).max(200),
    normalized_title: z.string().min(1).max(200),
    cifraclub_url: z.string().nullable().optional(),
    cifraclub_verified: z.boolean().optional(),
    preview_audio_url: z.string().nullable().optional(),
    detected_key: z.string().min(1).max(6),
    key_confidence: z.number().min(0).max(1),
    vocal_min_midi: z.number().int().min(24).max(96),
    vocal_max_midi: z.number().int().min(24).max(96),
    vocal_p10_midi: z.number().int().min(24).max(96),
    vocal_median_midi: z.number().int().min(24).max(96),
    vocal_p90_midi: z.number().int().min(24).max(96),
    melody_contour: z.array(z.tuple([z.number().min(0), z.number().min(24).max(96)])).min(20).max(400),
    preferred_instrument: z.enum(["guitar", "keyboard", "bass", "ukulele"]).default("guitar"),
    allow_capo: z.boolean().default(true),
  })
  .refine(
    (d) => d.vocal_p10_midi <= d.vocal_median_midi && d.vocal_median_midi <= d.vocal_p90_midi,
    "Percentis MIDI inconsistentes"
  );

export async function POST(req: NextRequest, context: { params: Promise<{ videoId: string }> }) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const { videoId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json({ detail: "videoId inválido" }, { status: 422 });
  }

  const allowed = await checkWriteRateLimit(`contour:${user.id}`, 10, 3600);
  if (!allowed) {
    return NextResponse.json({ detail: "Limite de gravações por hora atingido." }, { status: 429 });
  }

  const json = await req.json().catch(() => null);
  const parsed = contourSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ detail: parsed.error.issues[0]?.message || "Contorno inválido" }, { status: 422 });
  }

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from("vocal_profiles").select("*").eq("user_id", user.id).maybeSingle();
  if (!profile) {
    return NextResponse.json({ detail: "Perfil vocal não encontrado" }, { status: 400 });
  }

  const d = parsed.data;
  const { data: existing } = await admin.from("songs_cache").select("*").eq("youtube_video_id", videoId).maybeSingle();

  let song = existing;
  // Não sobrescreve análise de alta precisão (replicate_webhook) com browser_preview
  if (!existing || existing.status !== "completed" || existing.analysis_source !== "replicate_webhook") {
    const songPayload = {
      youtube_video_id: videoId,
      youtube_url: `https://www.youtube.com/watch?v=${videoId}`,
      raw_title: d.raw_title,
      normalized_artist: d.normalized_artist,
      normalized_title: d.normalized_title,
      detected_key: d.detected_key,
      key_confidence: d.key_confidence,
      vocal_min_midi: d.vocal_min_midi,
      vocal_max_midi: d.vocal_max_midi,
      vocal_p10_midi: d.vocal_p10_midi,
      vocal_median_midi: d.vocal_median_midi,
      vocal_p90_midi: d.vocal_p90_midi,
      melody_contour: d.melody_contour,
      cifraclub_url: d.cifraclub_url || null,
      cifraclub_verified: Boolean(d.cifraclub_verified),
      analysis_source: "browser_preview",
      preview_audio_url: d.preview_audio_url || null,
      sample_count: existing ? (existing.sample_count || 1) + 1 : 1,
      status: "completed",
    };

    const { data: upserted, error } = await admin
      .from("songs_cache")
      .upsert(songPayload, { onConflict: "youtube_video_id" })
      .select()
      .single();

    if (error) return NextResponse.json({ detail: error.message }, { status: 500 });
    song = upserted;
  }

  const transp = calculateOptimalTransposition({
    songP10: song.vocal_p10_midi,
    songP90: song.vocal_p90_midi,
    songMin: song.vocal_min_midi,
    songMax: song.vocal_max_midi,
    comfortMin: profile.comfort_min_midi,
    comfortMax: profile.comfort_max_midi,
    absMin: profile.min_midi,
    absMax: profile.max_midi,
    originalKey: song.detected_key,
  });

  const capo = d.allow_capo ? suggestCapo(transp.recommended_key, d.preferred_instrument) : null;
  const dangerZones = findDangerZones(
    song.melody_contour || [],
    transp.semitone_shift,
    profile.min_midi,
    profile.max_midi,
    profile.comfort_min_midi,
    profile.comfort_max_midi
  );
  const cifraclubUrl = CifraClubLinkBuilder.buildUrl(song.cifraclub_url, transp.recommended_key, d.preferred_instrument);
  const whatsappText = buildWhatsappShareText({
    title: song.normalized_title,
    artist: song.normalized_artist,
    originalKey: song.detected_key,
    recommendedKey: transp.recommended_key,
    semitoneShift: transp.semitone_shift,
    capoSuggestion: capo,
    cifraclubUrl,
  });

  const { data: savedAnalysis } = await admin
    .from("user_song_analyses")
    .insert({
      user_id: user.id,
      song_id: song.id,
      analysis_mode: "profile_match",
      recommended_key: transp.recommended_key,
      semitone_shift: transp.semitone_shift,
      capo_fret: capo ? capo.fret : 0,
      capo_chord_shape: capo ? capo.chord_shape : null,
      comfort_score: transp.comfort_score,
      danger_zones: dangerZones,
      generated_cifraclub_url: cifraclubUrl,
    })
    .select()
    .single();

  return NextResponse.json(
    {
      status: "completed",
      analysis_id: savedAnalysis.id,
      song: {
        id: song.id,
        youtube_video_id: song.youtube_video_id,
        artist: song.normalized_artist,
        title: song.normalized_title,
        original_key: song.detected_key,
        vocal_range_notes: [midiToNoteName(song.vocal_p10_midi), midiToNoteName(song.vocal_p90_midi)],
        melody_contour: song.melody_contour || [],
      },
      recommendation: {
        recommended_key: transp.recommended_key,
        semitone_shift: transp.semitone_shift,
        comfort_score: transp.comfort_score,
        capo_suggestion: capo,
        danger_zones: dangerZones,
        cifraclub_url: cifraclubUrl,
        whatsapp_share_text: whatsappText,
      },
    },
    { status: 201 }
  );
}
