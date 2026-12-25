import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { findOfficialPreviewUrl, resolveCifraClubCanonicalUrl } from "@/lib/catalog-resolver";
import {
  buildWhatsappShareText,
  calculateOptimalTransposition,
  CifraClubLinkBuilder,
  findDangerZones,
  midiToNoteName,
  suggestCapo,
} from "@/lib/music-theory";
import { signPreviewToken } from "@/lib/proxy-token";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";
import { extractYoutubeVideoId, fetchYoutubeOEmbed, normalizeTitle } from "@/lib/youtube";

const bodySchema = z.object({
  youtube_url: z.string().min(10).max(500),
  preferred_instrument: z.enum(["guitar", "keyboard", "bass", "ukulele"]).default("guitar"),
  allow_capo: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const json = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ detail: "URL do YouTube inválida" }, { status: 422 });
  }

  let videoId: string;
  try {
    videoId = extractYoutubeVideoId(parsed.data.youtube_url);
  } catch (err: unknown) {
    return NextResponse.json({ detail: err instanceof Error ? err.message : "URL inválida" }, { status: 422 });
  }

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from("vocal_profiles").select("*").eq("user_id", user.id).maybeSingle();
  if (!profile) {
    return NextResponse.json({ detail: "Calibre seu perfil vocal antes de analisar uma música." }, { status: 400 });
  }

  const { data: song } = await admin.from("songs_cache").select("*").eq("youtube_video_id", videoId).maybeSingle();

  // Cache Hit (< 400ms)
  if (song && song.status === "completed") {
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

    const capo = parsed.data.allow_capo ? suggestCapo(transp.recommended_key, parsed.data.preferred_instrument) : null;
    const dangerZones = findDangerZones(
      song.melody_contour || [],
      transp.semitone_shift,
      profile.min_midi,
      profile.max_midi,
      profile.comfort_min_midi,
      profile.comfort_max_midi
    );
    const cifraclubUrl = CifraClubLinkBuilder.buildUrl(
      song.cifraclub_url,
      transp.recommended_key,
      parsed.data.preferred_instrument
    );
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

    return NextResponse.json({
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
    });
  }

  // Cache Miss -> Resolve metadados via oEmbed + Preview oficial 30s (iTunes/Deezer) + Cifra Club
  const oembed = await fetchYoutubeOEmbed(videoId);
  const { artist, title } = normalizeTitle(oembed.rawTitle, oembed.authorName);
  const [cifraRes, previewUrl] = await Promise.all([
    resolveCifraClubCanonicalUrl(artist, title),
    findOfficialPreviewUrl(artist, title),
  ]);

  let previewProxyUrl: string | null = null;
  if (previewUrl) {
    try {
      const token = signPreviewToken(previewUrl, 300);
      previewProxyUrl = `/api/v1/audio-proxy?token=${encodeURIComponent(token)}`;
    } catch {
      previewProxyUrl = null;
    }
  }

  return NextResponse.json({
    status: "requires_client_analysis",
    song_metadata: {
      youtube_video_id: videoId,
      raw_title: oembed.rawTitle,
      normalized_artist: artist,
      normalized_title: title,
      cifraclub_url: cifraRes.url,
      cifraclub_verified: cifraRes.verified,
      preview_audio_url: previewUrl,
      preview_proxy_url: previewProxyUrl,
    },
  });
}
