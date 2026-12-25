import React, { useEffect, useState } from "react";
import { LogOut, Mic, Music2, Radio, Search, Sparkles } from "lucide-react";
import { AnalysisResultCard } from "./components/AnalysisResultCard";
import { LiveAcapellaModal } from "./components/LiveAcapellaModal";
import { RehearsalRoomView } from "./components/RehearsalRoomView";
import { VocalCalibration } from "./components/VocalCalibration";
import { api, CompletedAnalysisResponse, VocalProfile } from "./lib/api";
import { supabase } from "./lib/supabase";

type Tab = "analyze" | "calibration" | "rooms";

export function App() {
  const [session, setSession] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [authMsg, setAuthMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>("analyze");
  const [profile, setProfile] = useState<VocalProfile | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [jobState, setJobState] = useState<{ job_id: string; stage: string; progress: number } | null>(null);
  const [result, setResult] = useState<CompletedAnalysisResponse | null>(null);
  const [acapellaOpen, setAcapellaOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detecta rota pública /sala/{shareCode}
  const pathMatch = window.location.pathname.match(/^\/sala\/([A-Za-z0-9-]+)$/);
  const publicRoomCode = pathMatch ? pathMatch[1] : null;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    api
      .getVocalProfile()
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [session]);

  // Suporte ao Web Share Target (/share-target?url=...&text=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedUrl = params.get("url") || params.get("text") || "";
    const ytMatch = sharedUrl.match(/https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\S+/);
    if (ytMatch) {
      setYoutubeUrl(ytMatch[0]);
    }
  }, []);

  // Escuta progresso do job via Supabase Realtime + fallback de polling leve
  useEffect(() => {
    if (!jobState?.job_id) return;
    const jobId = jobState.job_id;

    const channel = supabase
      .channel(`job-${jobId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "processing_jobs", filter: `id=eq.${jobId}` },
        async (payload) => {
          const row = payload.new as any;
          setJobState({ job_id: jobId, stage: row.stage, progress: row.progress });
          if (row.stage === "done") {
            const fresh = await api.analyzeYoutube(youtubeUrl, profile?.preferred_instrument || "guitar");
            if (fresh.status === "completed") {
              setResult(fresh);
              setJobState(null);
            }
          } else if (row.stage === "failed") {
            setError(row.error_detail || "Falha ao processar música");
            setJobState(null);
          }
        }
      )
      .subscribe();

    const interval = window.setInterval(async () => {
      try {
        const st = await api.getJobStatus(jobId);
        setJobState({ job_id: jobId, stage: st.stage, progress: st.progress });
        if (st.stage === "done") {
          const fresh = await api.analyzeYoutube(youtubeUrl, profile?.preferred_instrument || "guitar");
          if (fresh.status === "completed") {
            setResult(fresh);
            setJobState(null);
          }
        } else if (st.stage === "failed") {
          setError(st.error || "Falha ao processar música");
          setJobState(null);
        }
      } catch {
        // ignora erros transitórios de polling
      }
    }, 3000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [jobState?.job_id]);

  if (publicRoomCode) {
    return (
      <div className="min-h-screen bg-slate-950 p-4 max-w-2xl mx-auto">
        <header className="py-4 flex items-center gap-2 text-emerald-400 font-bold text-lg">
          <Music2 className="w-6 h-6" /> TomCerto · Sala da Banda
        </header>
        <RehearsalRoomView shareCode={publicRoomCode} />
      </div>
    );
  }

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error: err } = await supabase.auth.signInWithOtp({ email });
    setAuthMsg(err ? err.message : "Link de acesso enviado para o seu e-mail!");
  };

  const handleGoogleLogin = async () => {
    await supabase.auth.signInWithOAuth({ provider: "google" });
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.analyzeYoutube(youtubeUrl.trim(), profile?.preferred_instrument || "guitar");
      if (res.status === "completed") {
        setResult(res);
      } else {
        setJobState({ job_id: res.job_id, stage: res.stage, progress: res.progress });
      }
    } catch (err: any) {
      setError(err?.message || "Erro ao analisar link");
    } finally {
      setLoading(false);
    }
  };

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-5">
          <div className="flex items-center gap-2 text-emerald-400 font-bold text-xl">
            <Music2 className="w-7 h-7" /> TomCerto
          </div>
          <p className="text-sm text-slate-300">
            Cole um link do YouTube, descubra o tom ideal para sua voz e envie a cifra já transposta para a banda.
          </p>
          <button
            onClick={handleGoogleLogin}
            className="w-full rounded-xl bg-white text-slate-950 font-semibold py-2.5 text-sm hover:bg-slate-200 transition"
          >
            Entrar com Google
          </button>
          <form onSubmit={handleMagicLink} className="space-y-2.5 pt-2 border-t border-slate-800">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2.5 text-sm text-white"
            />
            <button className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm">
              Receber Magic Link
            </button>
          </form>
          {authMsg && <p className="text-xs text-emerald-400">{authMsg}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 pb-20">
      <header className="border-b border-slate-800/80 bg-slate-950/90 sticky top-0 z-30 backdrop-blur">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-emerald-400 font-bold text-lg">
            <Music2 className="w-6 h-6" /> TomCerto
          </div>
          <div className="flex items-center gap-3">
            {profile && (
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
                {profile.display_name} · {profile.comfort_range_notes?.join("–")}
              </span>
            )}
            <button
              onClick={() => supabase.auth.signOut()}
              className="text-slate-400 hover:text-white"
              title="Sair"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 space-y-5">
        {!profile && tab !== "calibration" && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-center justify-between gap-3">
            <p className="text-xs text-amber-200">Calibre sua tessitura vocal uma única vez para calcular o tom ideal.</p>
            <button
              onClick={() => setTab("calibration")}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs shrink-0"
            >
              Calibrar Agora
            </button>
          </div>
        )}

        {tab === "analyze" && (
          <div className="space-y-5">
            <form onSubmit={handleAnalyze} className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
              <label className="text-xs font-medium text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> Link do YouTube
              </label>
              <div className="flex gap-2">
                <input
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://youtu.be/... ou youtube.com/watch?v=..."
                  className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2.5 text-sm text-white"
                />
                <button
                  disabled={loading}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Search className="w-4 h-4" /> Analisar
                </button>
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </form>

            {jobState && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Processando áudio ({jobState.stage})...</span>
                  <span>{jobState.progress}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full bg-emerald-500 transition-all" style={{ width: `${jobState.progress}%` }} />
                </div>
              </div>
            )}

            {result && (
              <AnalysisResultCard
                data={result}
                onUpdate={setResult}
                onOpenAcapella={() => setAcapellaOpen(true)}
              />
            )}
          </div>
        )}

        {tab === "calibration" && <VocalCalibration initialProfile={profile} onSaved={setProfile} />}
        {tab === "rooms" && <RehearsalRoomView />}
      </main>

      {acapellaOpen && result && (
        <LiveAcapellaModal
          songId={result.song.id}
          instrument={profile?.preferred_instrument || "guitar"}
          onClose={() => setAcapellaOpen(false)}
          onMatched={(res) => {
            setResult({
              ...result,
              analysis_id: res.analysis_id,
              recommendation: {
                ...result.recommendation,
                recommended_key: res.detected_singer_key,
                semitone_shift: res.semitone_shift_from_original,
                capo_suggestion: res.capo_suggestion,
                cifraclub_url: res.cifraclub_url,
                whatsapp_share_text: res.whatsapp_share_text,
              },
            });
            setAcapellaOpen(false);
          }}
        />
      )}

      <nav className="fixed bottom-0 inset-x-0 border-t border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-2xl mx-auto grid grid-cols-3 text-xs">
          <button
            onClick={() => setTab("analyze")}
            className={`py-3 flex flex-col items-center gap-1 ${tab === "analyze" ? "text-emerald-400" : "text-slate-400"}`}
          >
            <Search className="w-4 h-4" /> Analisar
          </button>
          <button
            onClick={() => setTab("calibration")}
            className={`py-3 flex flex-col items-center gap-1 ${tab === "calibration" ? "text-emerald-400" : "text-slate-400"}`}
          >
            <Mic className="w-4 h-4" /> Minha Voz
          </button>
          <button
            onClick={() => setTab("rooms")}
            className={`py-3 flex flex-col items-center gap-1 ${tab === "rooms" ? "text-emerald-400" : "text-slate-400"}`}
          >
            <Radio className="w-4 h-4" /> Sala Ensaio
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
