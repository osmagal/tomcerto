"use client";

import React, { useEffect, useState } from "react";
import { AudioWaveform, Guitar, LogOut, Mic, Music2, Radio, Search, Sparkles, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { AcapellaRecorder } from "./AcapellaRecorder";
import { AnalysisResultCard, type CompletedAnalysisData } from "./AnalysisResultCard";
import { BrowserAnalyzerProgress, type ClientAnalysisMetadata } from "./BrowserAnalyzerProgress";
import { RehearsalRoomClient } from "./RehearsalRoomClient";
import { VocalTuner, type VocalProfileDTO } from "./VocalTuner";

interface Props {
  initialSharedUrl?: string;
  initialTab?: "analyze" | "calibration" | "rooms";
}

export const TomCertoApp: React.FC<Props> = ({ initialSharedUrl = "", initialTab = "analyze" }) => {
  const supabase = createClient();
  const [session, setSession] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [authMsg, setAuthMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<"analyze" | "calibration" | "rooms">(initialTab);
  const [profile, setProfile] = useState<VocalProfileDTO | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState(initialSharedUrl);
  const [loading, setLoading] = useState(false);
  const [clientMeta, setClientMeta] = useState<ClientAnalysisMetadata | null>(null);
  const [result, setResult] = useState<CompletedAnalysisData | null>(null);
  const [acapellaOpen, setAcapellaOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    fetch("/api/v1/vocal-profile")
      .then((r) => (r.ok ? r.json() : null))
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [session]);

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error: err } = await supabase.auth.signInWithOtp({ email });
    setAuthMsg(err ? err.message : "Link de acesso enviado para o seu e-mail!");
  };

  const handleGoogleLogin = async () => {
    setAuthMsg(null);
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (err) setAuthMsg(err.message);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setClientMeta(null);

    try {
      const resp = await fetch("/api/v1/analyses/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          youtube_url: youtubeUrl.trim(),
          preferred_instrument: profile?.preferred_instrument || "guitar",
          allow_capo: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "Erro ao analisar música");

      if (data.status === "completed") {
        setResult(data);
      } else if (data.status === "requires_client_analysis") {
        setClientMeta(data.song_metadata);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao analisar link");
    } finally {
      setLoading(false);
    }
  };

  if (!session) {
    return (
      <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4">
        <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[560px] h-[360px] rounded-full bg-emerald-500/15 blur-3xl" />
        <div className="relative w-full max-w-md rounded-3xl border border-white/10 bg-slate-900/80 backdrop-blur-xl p-7 shadow-2xl space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
              <Music2 className="w-4 h-4" /> TomCerto Studio
            </div>
            <h1 className="font-display text-3xl tracking-tight text-white">
              O tom certo para <span className="text-emerald-400">cada voz</span>
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Cole um link do YouTube, descubra a tonalidade ideal para sua tessitura e envie a cifra já transposta para a banda.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-2xl bg-slate-950/70 border border-white/5 p-3">
              <AudioWaveform className="w-4 h-4 text-emerald-400 mx-auto mb-1.5" />
              <span className="text-[11px] font-medium text-slate-300 block">Análise Vocal</span>
            </div>
            <div className="rounded-2xl bg-slate-950/70 border border-white/5 p-3">
              <Guitar className="w-4 h-4 text-orange-400 mx-auto mb-1.5" />
              <span className="text-[11px] font-medium text-slate-300 block">Capo + Cifra</span>
            </div>
            <div className="rounded-2xl bg-slate-950/70 border border-white/5 p-3">
              <Users className="w-4 h-4 text-sky-400 mx-auto mb-1.5" />
              <span className="text-[11px] font-medium text-slate-300 block">Sala Ao Vivo</span>
            </div>
          </div>

          <div className="space-y-3">
            <button
              onClick={handleGoogleLogin}
              className="w-full min-h-[46px] rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-200 transition-colors duration-200 flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
              </svg>
              Entrar com Google
            </button>

            <form onSubmit={handleMagicLink} className="space-y-2.5 pt-3 border-t border-white/10">
              <label htmlFor="login-email" className="sr-only">E-mail</label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              />
              <button className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
                Receber Magic Link
              </button>
            </form>
          </div>
          {authMsg && <p className="text-xs text-emerald-400 text-center">{authMsg}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen relative pb-24">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-emerald-500/8 via-sky-500/5 to-transparent" />

      <header className="border-b border-white/10 bg-[#070b14]/85 sticky top-0 z-30 backdrop-blur-xl">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Music2 className="w-5 h-5" />
            </div>
            <span className="font-display text-xl tracking-wide text-white">TomCerto</span>
          </div>
          <div className="flex items-center gap-2">
            {profile && (
              <button
                onClick={() => setTab("calibration")}
                className="min-h-[36px] text-xs px-3 py-1.5 rounded-full bg-slate-900/90 border border-white/10 text-slate-200 hover:border-emerald-500/40 transition"
              >
                {profile.display_name} · <span className="text-emerald-400 font-semibold">{profile.comfort_range_notes?.join("–")}</span>
              </button>
            )}
            <button
              onClick={() => supabase.auth.signOut()}
              aria-label="Sair da conta"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition"
              title="Sair"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative max-w-2xl mx-auto p-4 space-y-5">
        {!profile && tab !== "calibration" && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-center justify-between gap-3">
            <p className="text-xs leading-relaxed text-amber-200">
              Calibre sua tessitura vocal uma única vez para calcular o tom ideal para sua voz.
            </p>
            <button
              onClick={() => setTab("calibration")}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shrink-0 transition"
            >
              Calibrar Agora
            </button>
          </div>
        )}

        {tab === "analyze" && (
          <div className="space-y-5">
            <form
              onSubmit={handleAnalyze}
              className="rounded-2xl border border-white/10 bg-slate-900/75 backdrop-blur-md p-5 shadow-xl space-y-3.5"
            >
              <label htmlFor="yt-url-input" className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" /> Link do YouTube
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="yt-url-input"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://youtu.be/... ou youtube.com/watch?v=..."
                  className="flex-1 min-w-0 min-h-[46px] rounded-xl bg-slate-950/90 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                />
                <button
                  disabled={loading}
                  className="min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-200 disabled:opacity-50 shrink-0"
                >
                  <Search className="w-4 h-4" /> {loading ? "Buscando..." : "Analisar"}
                </button>
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </form>

            {clientMeta && (
              <BrowserAnalyzerProgress
                metadata={clientMeta}
                instrument={profile?.preferred_instrument || "guitar"}
                onCompleted={(res) => {
                  setClientMeta(null);
                  setResult(res);
                }}
                onError={(msg) => {
                  setClientMeta(null);
                  setError(msg);
                }}
              />
            )}

            {result && (
              <AnalysisResultCard data={result} onUpdate={setResult} onOpenAcapella={() => setAcapellaOpen(true)} />
            )}
          </div>
        )}

        {tab === "calibration" && <VocalTuner initialProfile={profile} onSaved={setProfile} />}
        {tab === "rooms" && <RehearsalRoomClient />}
      </main>

      {acapellaOpen && result && (
        <AcapellaRecorder
          analysisId={result.analysis_id}
          originalKey={result.song.original_key}
          songContour={result.song.melody_contour || []}
          onClose={() => setAcapellaOpen(false)}
          onMatched={(rec) => {
            setResult({ ...result, recommendation: rec });
            setAcapellaOpen(false);
          }}
        />
      )}

      <nav
        aria-label="Navegação principal"
        className="fixed bottom-0 inset-x-0 border-t border-white/10 bg-[#070b14]/90 backdrop-blur-xl z-30"
      >
        <div className="max-w-2xl mx-auto grid grid-cols-3 gap-2 px-3 py-1.5 text-xs">
          <button
            onClick={() => setTab("analyze")}
            aria-current={tab === "analyze" ? "page" : undefined}
            className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 font-medium transition ${
              tab === "analyze" ? "text-emerald-400 bg-emerald-500/10" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Search className="w-4 h-4" /> Analisar
          </button>
          <button
            onClick={() => setTab("calibration")}
            aria-current={tab === "calibration" ? "page" : undefined}
            className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 font-medium transition ${
              tab === "calibration" ? "text-emerald-400 bg-emerald-500/10" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Mic className="w-4 h-4" /> Minha Voz
          </button>
          <button
            onClick={() => setTab("rooms")}
            aria-current={tab === "rooms" ? "page" : undefined}
            className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 font-medium transition ${
              tab === "rooms" ? "text-emerald-400 bg-emerald-500/10" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Radio className="w-4 h-4" /> Sala Ensaio
          </button>
        </div>
      </nav>
    </div>
  );
};
