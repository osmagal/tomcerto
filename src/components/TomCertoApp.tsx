"use client";

import React, { useEffect, useState } from "react";
import { LogOut, Mic, Music2, Radio, Search, Sparkles } from "lucide-react";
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
            <button onClick={() => supabase.auth.signOut()} className="text-slate-400 hover:text-white" title="Sair">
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
};
