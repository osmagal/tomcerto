import { supabase } from "./supabase";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const headers: Record<string, string> = {
    ...authHeaders,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (!(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.detail || `Erro ${resp.status}`);
  }
  return resp.json();
}

export interface VocalProfile {
  id?: string;
  display_name: string;
  voice_type: string;
  min_midi: number;
  max_midi: number;
  comfort_min_midi: number;
  comfort_max_midi: number;
  preferred_instrument: "guitar" | "keyboard" | "bass" | "ukulele";
  comfort_range_notes?: [string, string];
  full_range_notes?: [string, string];
}

export interface DangerZone {
  start_sec: number;
  end_sec: number;
  peak_midi: number;
  peak_note: string;
  type: string;
}

export interface Recommendation {
  recommended_key: string;
  semitone_shift: number;
  comfort_score: number | null;
  capo_suggestion: { fret: number; chord_shape: string; reason: string } | null;
  danger_zones: DangerZone[];
  cifraclub_url: string | null;
  whatsapp_share_text: string;
}

export interface CompletedAnalysisResponse {
  status: "completed";
  analysis_id: string;
  song: {
    id: string;
    youtube_video_id: string;
    artist: string;
    title: string;
    original_key: string;
    vocal_range_notes: [string, string];
  };
  recommendation: Recommendation;
}

export interface ProcessingJobResponse {
  status: "processing";
  job_id: string;
  song_id: string;
  stage: string;
  progress: number;
}

export const api = {
  getVocalProfile: () => apiFetch<VocalProfile>("/vocal-profile"),
  upsertVocalProfile: (payload: VocalProfile) =>
    apiFetch<VocalProfile>("/vocal-profile", { method: "PUT", body: JSON.stringify(payload) }),
  analyzeYoutube: (youtube_url: string, preferred_instrument = "guitar", allow_capo = true) =>
    apiFetch<CompletedAnalysisResponse | ProcessingJobResponse>("/analyses/youtube", {
      method: "POST",
      body: JSON.stringify({ youtube_url, preferred_instrument, allow_capo }),
    }),
  getJobStatus: (jobId: string) =>
    apiFetch<{ job_id: string; song_id: string; stage: string; progress: number; analysis_id: string | null; error: string | null }>(
      `/jobs/${jobId}`
    ),
  listAnalyses: () => apiFetch<{ items: any[] }>("/analyses"),
  patchAnalysis: (analysisId: string, body: { custom_key?: string; cifraclub_url_override?: string; allow_capo?: boolean }) =>
    apiFetch<{ analysis_id: string; recommendation: Recommendation }>(`/analyses/${analysisId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  matchAcapella: (songId: string, wavBlob: Blob, preferredInstrument = "guitar") => {
    const fd = new FormData();
    fd.append("audio", wavBlob, "acapella.wav");
    fd.append("preferred_instrument", preferredInstrument);
    return apiFetch<any>(`/analyses/${songId}/match-acapella`, { method: "POST", body: fd });
  },
  createRoom: (name: string) => apiFetch<any>("/rooms", { method: "POST", body: JSON.stringify({ name }) }),
  listRooms: () => apiFetch<{ rooms: any[] }>("/rooms"),
  addRoomItem: (roomId: string, analysis_id: string, notes?: string) =>
    apiFetch<any>(`/rooms/${roomId}/items`, { method: "POST", body: JSON.stringify({ analysis_id, notes }) }),
  setRoomActiveItem: (roomId: string, active_item_id: string, override_key?: string) =>
    apiFetch<any>(`/rooms/${roomId}/active-item`, {
      method: "PATCH",
      body: JSON.stringify({ active_item_id, override_key }),
    }),
  getPublicRoom: (shareCode: string) =>
    fetch(`${API_BASE}/public/rooms/${shareCode}`).then(async (r) => {
      if (!r.ok) throw new Error("Sala não encontrada");
      return r.json();
    }),
};
