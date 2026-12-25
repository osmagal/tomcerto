from __future__ import annotations

import secrets
import string
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status

from app.config import settings
from app.core.acapella_matcher import (
    extract_pitch_contour_from_wav,
    match_acapella_shift,
    validate_audio_magic_bytes,
)
from app.core.music_theory import (
    CifraClubLinkBuilder,
    build_whatsapp_share_text,
    calculate_optimal_transposition,
    compute_semitone_shift,
    find_danger_zones,
    midi_to_note_name,
    suggest_capo,
    transpose_key,
)
from app.core.youtube import extract_youtube_video_id, validate_cifraclub_url
from app.models.schemas import (
    AnalysisPatchRequest,
    RoomActiveItemPatch,
    RoomCreateRequest,
    RoomItemAddRequest,
    VocalProfileUpsert,
    YoutubeAnalysisRequest,
)
from app.services.auth import AuthenticatedUser, get_current_user
from app.services.redis_client import acquire_video_lock, check_rate_limit, enqueue_audio_job
from app.services.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/v1")


def _build_recommendation_payload(
    song: dict,
    profile: Optional[dict],
    recommended_key: str,
    semitone_shift: int,
    comfort_score: Optional[int],
    instrument: str,
    allow_capo: bool,
    cifraclub_base_url: Optional[str] = None,
) -> dict:
    capo = suggest_capo(recommended_key, instrument) if allow_capo else None
    danger_zones = []
    if profile:
        danger_zones = find_danger_zones(
            song.get("melody_contour") or [],
            semitone_shift,
            profile["min_midi"],
            profile["max_midi"],
            profile["comfort_min_midi"],
            profile["comfort_max_midi"],
        )

    base_url = cifraclub_base_url or song.get("cifraclub_url")
    cifraclub_url = CifraClubLinkBuilder.build_url(base_url, recommended_key, instrument)
    whatsapp_text = build_whatsapp_share_text(
        title=song["normalized_title"],
        artist=song["normalized_artist"],
        original_key=song["detected_key"],
        recommended_key=recommended_key,
        semitone_shift=semitone_shift,
        capo_suggestion=capo,
        cifraclub_url=cifraclub_url,
    )

    return {
        "recommended_key": recommended_key,
        "semitone_shift": semitone_shift,
        "comfort_score": comfort_score,
        "capo_suggestion": capo,
        "danger_zones": danger_zones,
        "cifraclub_url": cifraclub_url,
        "whatsapp_share_text": whatsapp_text,
    }


@router.get("/vocal-profile")
async def get_vocal_profile(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    res = sb.table("vocal_profiles").select("*").eq("user_id", user.user_id).maybe_single().execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Perfil vocal ainda não calibrado")
    p = res.data
    return {
        **p,
        "comfort_range_notes": [midi_to_note_name(p["comfort_min_midi"]), midi_to_note_name(p["comfort_max_midi"])],
        "full_range_notes": [midi_to_note_name(p["min_midi"]), midi_to_note_name(p["max_midi"])],
    }


@router.put("/vocal-profile")
async def upsert_vocal_profile(
    body: VocalProfileUpsert,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    payload = {
        "user_id": user.user_id,
        "display_name": body.display_name,
        "voice_type": body.voice_type,
        "min_midi": body.min_midi,
        "max_midi": body.max_midi,
        "comfort_min_midi": body.comfort_min_midi,
        "comfort_max_midi": body.comfort_max_midi,
        "preferred_instrument": body.preferred_instrument,
    }
    res = sb.table("vocal_profiles").upsert(payload, on_conflict="user_id").execute()
    saved = res.data[0]
    return {
        "id": saved["id"],
        "comfort_range_notes": [midi_to_note_name(body.comfort_min_midi), midi_to_note_name(body.comfort_max_midi)],
        "full_range_notes": [midi_to_note_name(body.min_midi), midi_to_note_name(body.max_midi)],
        "updated_at": saved["updated_at"],
    }


@router.post("/analyses/youtube")
async def analyze_youtube(
    request: Request,
    body: YoutubeAnalysisRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    try:
        video_id = extract_youtube_video_id(body.youtube_url)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    sb = get_supabase_admin()
    profile_res = sb.table("vocal_profiles").select("*").eq("user_id", user.user_id).maybe_single().execute()
    profile = profile_res.data
    if not profile:
        raise HTTPException(
            status_code=400,
            detail="Calibre seu perfil vocal antes de analisar uma música.",
        )

    song_res = sb.table("songs_cache").select("*").eq("youtube_video_id", video_id).maybe_single().execute()
    song = song_res.data

    # Cache Hit (< 400ms)
    if song and song["status"] == "completed":
        transp = calculate_optimal_transposition(
            song_p10=song["vocal_p10_midi"],
            song_p90=song["vocal_p90_midi"],
            song_min=song["vocal_min_midi"],
            song_max=song["vocal_max_midi"],
            comfort_min=profile["comfort_min_midi"],
            comfort_max=profile["comfort_max_midi"],
            abs_min=profile["min_midi"],
            abs_max=profile["max_midi"],
            original_key=song["detected_key"],
        )
        rec = _build_recommendation_payload(
            song=song,
            profile=profile,
            recommended_key=transp.recommended_key,
            semitone_shift=transp.semitone_shift,
            comfort_score=transp.comfort_score,
            instrument=body.preferred_instrument,
            allow_capo=body.allow_capo,
        )
        capo = rec["capo_suggestion"]
        saved_analysis = (
            sb.table("user_song_analyses")
            .insert(
                {
                    "user_id": user.user_id,
                    "song_id": song["id"],
                    "analysis_mode": "profile_match",
                    "recommended_key": transp.recommended_key,
                    "semitone_shift": transp.semitone_shift,
                    "capo_fret": capo["fret"] if capo else 0,
                    "capo_chord_shape": capo["chord_shape"] if capo else None,
                    "comfort_score": transp.comfort_score,
                    "danger_zones": rec["danger_zones"],
                    "generated_cifraclub_url": rec["cifraclub_url"],
                }
            )
            .execute()
            .data[0]
        )
        return {
            "status": "completed",
            "analysis_id": saved_analysis["id"],
            "song": {
                "id": song["id"],
                "youtube_video_id": song["youtube_video_id"],
                "artist": song["normalized_artist"],
                "title": song["normalized_title"],
                "original_key": song["detected_key"],
                "vocal_range_notes": [
                    midi_to_note_name(song["vocal_p10_midi"]),
                    midi_to_note_name(song["vocal_p90_midi"]),
                ],
            },
            "recommendation": rec,
        }

    # Se já está em processamento, retorna o job existente sem duplicar
    if song and song["status"] in ("pending", "processing"):
        job_res = (
            sb.table("processing_jobs")
            .select("*")
            .eq("song_id", song["id"])
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if job_res.data:
            job = job_res.data[0]
            return {
                "status": "processing",
                "job_id": job["id"],
                "song_id": song["id"],
                "stage": job["stage"],
                "progress": job["progress"],
            }

    # Rate limit para análises inéditas (cache miss)
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(f"rl:user:{user.user_id}", settings.rate_limit_cache_miss_per_hour) or not check_rate_limit(
        f"rl:ip:{client_ip}", settings.rate_limit_cache_miss_per_hour * 2
    ):
        raise HTTPException(
            status_code=429,
            detail="Limite de análises inéditas por hora atingido. Tente novamente mais tarde.",
        )

    if not acquire_video_lock(video_id):
        raise HTTPException(status_code=409, detail="Música já está sendo enfileirada, tente em instantes.")

    canonical_yt_url = f"https://www.youtube.com/watch?v={video_id}"
    if not song:
        song = (
            sb.table("songs_cache")
            .insert(
                {
                    "youtube_video_id": video_id,
                    "youtube_url": canonical_yt_url,
                    "raw_title": "Processando...",
                    "normalized_artist": "Carregando",
                    "normalized_title": "Carregando",
                    "detected_key": "C",
                    "vocal_min_midi": 48,
                    "vocal_max_midi": 72,
                    "vocal_p10_midi": 52,
                    "vocal_median_midi": 60,
                    "vocal_p90_midi": 68,
                    "melody_contour": [],
                    "status": "pending",
                }
            )
            .execute()
            .data[0]
        )
    else:
        sb.table("songs_cache").update({"status": "pending", "error_message": None}).eq("id", song["id"]).execute()

    job = (
        sb.table("processing_jobs")
        .insert(
            {
                "song_id": song["id"],
                "requested_by": user.user_id,
                "stage": "queued",
                "progress": 5,
            }
        )
        .execute()
        .data[0]
    )

    try:
        enqueue_audio_job(
            {
                "job_id": job["id"],
                "song_id": song["id"],
                "youtube_video_id": video_id,
                "requested_by": user.user_id,
                "preferred_instrument": body.preferred_instrument,
                "allow_capo": body.allow_capo,
            }
        )
    except RuntimeError as exc:
        sb.table("processing_jobs").update({"stage": "failed", "error_detail": str(exc)}).eq("id", job["id"]).execute()
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    from fastapi.responses import JSONResponse

    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content={
            "status": "processing",
            "job_id": job["id"],
            "song_id": song["id"],
            "stage": "queued",
            "progress": 5,
        },
    )


@router.get("/jobs/{job_id}")
async def get_job_status(job_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    job_res = sb.table("processing_jobs").select("*").eq("id", job_id).maybe_single().execute()
    if not job_res.data:
        raise HTTPException(status_code=404, detail="Job não encontrado")
    job = job_res.data

    analysis_id = None
    if job["stage"] == "done":
        existing = (
            sb.table("user_song_analyses")
            .select("id")
            .eq("user_id", user.user_id)
            .eq("song_id", job["song_id"])
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if existing.data:
            analysis_id = existing.data[0]["id"]

    return {
        "job_id": job["id"],
        "song_id": job["song_id"],
        "stage": job["stage"],
        "progress": job["progress"],
        "analysis_id": analysis_id,
        "error": job.get("error_detail"),
    }


@router.get("/analyses")
async def list_user_analyses(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    res = (
        sb.table("user_song_analyses")
        .select("*, songs_cache(youtube_video_id, normalized_artist, normalized_title, detected_key, cifraclub_url)")
        .eq("user_id", user.user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    return {"items": res.data or []}


@router.post("/analyses/{song_id}/match-acapella")
async def match_acapella(
    song_id: str,
    audio: UploadFile = File(...),
    preferred_instrument: str = Form("guitar"),
    user: AuthenticatedUser = Depends(get_current_user),
):
    raw_bytes = await audio.read(settings.max_acapella_upload_bytes + 1)
    if len(raw_bytes) > settings.max_acapella_upload_bytes:
        raise HTTPException(status_code=413, detail="Áudio excede o limite de 2 MB")

    try:
        fmt = validate_audio_magic_bytes(raw_bytes)
        if fmt != "wav":
            raise HTTPException(
                status_code=422,
                detail="Envie áudio em formato WAV PCM 16-bit para alinhamento ao vivo.",
            )
        singer_midi = extract_pitch_contour_from_wav(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    sb = get_supabase_admin()
    song_res = sb.table("songs_cache").select("*").eq("id", song_id).maybe_single().execute()
    if not song_res.data or song_res.data["status"] != "completed":
        raise HTTPException(status_code=404, detail="Música analisada não encontrada")
    song = song_res.data

    try:
        shift, confidence = match_acapella_shift(singer_midi, song.get("melody_contour") or [])
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    detected_singer_key = transpose_key(song["detected_key"], shift)
    profile = sb.table("vocal_profiles").select("*").eq("user_id", user.user_id).maybe_single().execute().data
    rec = _build_recommendation_payload(
        song=song,
        profile=profile,
        recommended_key=detected_singer_key,
        semitone_shift=shift,
        comfort_score=int(round(confidence * 100)),
        instrument=preferred_instrument,
        allow_capo=True,
    )
    capo = rec["capo_suggestion"]
    saved = (
        sb.table("user_song_analyses")
        .insert(
            {
                "user_id": user.user_id,
                "song_id": song["id"],
                "analysis_mode": "live_acapella",
                "recommended_key": detected_singer_key,
                "semitone_shift": shift,
                "capo_fret": capo["fret"] if capo else 0,
                "capo_chord_shape": capo["chord_shape"] if capo else None,
                "comfort_score": rec["comfort_score"],
                "danger_zones": rec["danger_zones"],
                "generated_cifraclub_url": rec["cifraclub_url"],
            }
        )
        .execute()
        .data[0]
    )

    return {
        "analysis_id": saved["id"],
        "detected_singer_key": detected_singer_key,
        "semitone_shift_from_original": shift,
        "alignment_confidence": confidence,
        "capo_suggestion": rec["capo_suggestion"],
        "cifraclub_url": rec["cifraclub_url"],
        "whatsapp_share_text": rec["whatsapp_share_text"],
    }


@router.patch("/analyses/{analysis_id}")
async def patch_analysis(
    analysis_id: str,
    body: AnalysisPatchRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    res = (
        sb.table("user_song_analyses")
        .select("*")
        .eq("id", analysis_id)
        .eq("user_id", user.user_id)
        .maybe_single()
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Análise não encontrada")
    analysis = res.data

    song = sb.table("songs_cache").select("*").eq("id", analysis["song_id"]).single().execute().data
    profile = sb.table("vocal_profiles").select("*").eq("user_id", user.user_id).maybe_single().execute().data

    target_key = body.custom_key or analysis.get("custom_key") or analysis["recommended_key"]
    try:
        shift = compute_semitone_shift(song["detected_key"], target_key)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    override_url = None
    if body.cifraclub_url_override:
        try:
            override_url = validate_cifraclub_url(body.cifraclub_url_override)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    instrument = body.preferred_instrument or (profile["preferred_instrument"] if profile else "guitar")
    rec = _build_recommendation_payload(
        song=song,
        profile=profile,
        recommended_key=target_key,
        semitone_shift=shift,
        comfort_score=analysis.get("comfort_score"),
        instrument=instrument,
        allow_capo=body.allow_capo,
        cifraclub_base_url=override_url,
    )
    capo = rec["capo_suggestion"]

    sb.table("user_song_analyses").update(
        {
            "custom_key": target_key,
            "semitone_shift": shift,
            "capo_fret": capo["fret"] if capo else 0,
            "capo_chord_shape": capo["chord_shape"] if capo else None,
            "danger_zones": rec["danger_zones"],
            "generated_cifraclub_url": rec["cifraclub_url"],
        }
    ).eq("id", analysis_id).execute()

    return {"analysis_id": analysis_id, "recommendation": rec}


def _generate_share_code() -> str:
    letters = "".join(secrets.choice(string.ascii_uppercase) for _ in range(3))
    digits = "".join(secrets.choice(string.digits) for _ in range(3))
    return f"{letters}-{digits}"


@router.post("/rooms")
async def create_room(body: RoomCreateRequest, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    room = (
        sb.table("rehearsal_rooms")
        .insert(
            {
                "owner_id": user.user_id,
                "name": body.name,
                "share_code": _generate_share_code(),
                "is_live": True,
            }
        )
        .execute()
        .data[0]
    )
    return room


@router.get("/rooms")
async def list_rooms(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    res = sb.table("rehearsal_rooms").select("*").eq("owner_id", user.user_id).order("created_at", desc=True).execute()
    return {"rooms": res.data or []}


@router.post("/rooms/{room_id}/items")
async def add_room_item(
    room_id: str,
    body: RoomItemAddRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    room = sb.table("rehearsal_rooms").select("*").eq("id", room_id).eq("owner_id", user.user_id).maybe_single().execute().data
    if not room:
        raise HTTPException(status_code=404, detail="Sala não encontrada")

    existing_items = sb.table("rehearsal_room_items").select("position").eq("room_id", room_id).execute().data or []
    next_pos = max((item["position"] for item in existing_items), default=0) + 1

    item = (
        sb.table("rehearsal_room_items")
        .insert(
            {
                "room_id": room_id,
                "analysis_id": body.analysis_id,
                "position": next_pos,
                "notes": body.notes,
            }
        )
        .execute()
        .data[0]
    )
    if not room.get("active_item_id"):
        sb.table("rehearsal_rooms").update({"active_item_id": item["id"]}).eq("id", room_id).execute()

    return item


@router.patch("/rooms/{room_id}/active-item")
async def set_room_active_item(
    room_id: str,
    body: RoomActiveItemPatch,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    room = sb.table("rehearsal_rooms").select("*").eq("id", room_id).eq("owner_id", user.user_id).maybe_single().execute().data
    if not room:
        raise HTTPException(status_code=404, detail="Sala não encontrada")

    item = (
        sb.table("rehearsal_room_items")
        .select("*")
        .eq("id", body.active_item_id)
        .eq("room_id", room_id)
        .maybe_single()
        .execute()
        .data
    )
    if not item:
        raise HTTPException(status_code=404, detail="Item do repertório não encontrado")

    if body.override_key:
        analysis = sb.table("user_song_analyses").select("song_id").eq("id", item["analysis_id"]).single().execute().data
        song = sb.table("songs_cache").select("cifraclub_url").eq("id", analysis["song_id"]).single().execute().data
        capo = suggest_capo(body.override_key, "guitar")
        new_url = CifraClubLinkBuilder.build_url(song.get("cifraclub_url"), body.override_key, "guitar")
        sb.table("user_song_analyses").update(
            {
                "custom_key": body.override_key,
                "capo_fret": capo["fret"] if capo else 0,
                "capo_chord_shape": capo["chord_shape"] if capo else None,
                "generated_cifraclub_url": new_url,
            }
        ).eq("id", item["analysis_id"]).execute()

    updated = sb.table("rehearsal_rooms").update({"active_item_id": body.active_item_id}).eq("id", room_id).execute().data[0]
    return updated


@router.get("/public/rooms/{share_code}")
async def get_public_room(share_code: str):
    sb = get_supabase_admin()
    room = sb.table("rehearsal_rooms").select("*").eq("share_code", share_code.upper()).maybe_single().execute().data
    if not room:
        raise HTTPException(status_code=404, detail="Sala de ensaio não encontrada")

    items = (
        sb.table("rehearsal_room_items")
        .select(
            "id, position, notes, analysis_id, "
            "user_song_analyses(id, recommended_key, custom_key, capo_fret, capo_chord_shape, generated_cifraclub_url, "
            "songs_cache(normalized_artist, normalized_title, detected_key))"
        )
        .eq("room_id", room["id"])
        .order("position")
        .execute()
        .data
        or []
    )

    return {"room": room, "items": items}
