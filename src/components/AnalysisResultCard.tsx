"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink, Guitar, Mic, Share2 } from "lucide-react";
import { DangerZonesBar } from "./DangerZonesBar";
import { transposeKey, type CapoSuggestion, type DangerZone } from "@/lib/music-theory";

export interface CompletedAnalysisData {
  status: "completed";
  analysis_id: string;
  song: {
    id: string;
    youtube_video_id: string;
    artist: string;
    title: string;
    original_key: string;
    vocal_range_notes: [string, string];
    melody_contour?: number[][];
  };
  recommendation: {
    recommended_key: string;
    semitone_shift: number;
    comfort_score: number | null;
    capo_suggestion: CapoSuggestion | null;
    danger_zones: DangerZone[];
    cifraclub_url: string | null;
    whatsapp_share_text: string;
  };
}

interface Props {
  data: CompletedAnalysisData;
  onUpdate: (updated: CompletedAnalysisData) => void;
  onOpenAcapella: () => void;
}

export const AnalysisResultCard: React.FC<Props> = ({ data, onUpdate, onOpenAcapella }) => {
  const { song, recommendation } = data;
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [manualUrl, setManualUrl] = useState("");
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shiftKey = async (delta: number) => {
    setBusy(true);
    setError(null);
    try {
      const nextKey = transposeKey(recommendation.recommended_key, delta);
      const resp = await fetch(`/api/v1/analyses/${data.analysis_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ custom_key: nextKey }),
      });
      if (!resp.ok) throw new Error("Erro ao ajustar tom");
      const res = await resp.json();
      onUpdate({ ...data, recommendation: res.recommendation });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao ajustar tom");
    } finally {
      setBusy(false);
    }
  };

  const applyManualUrl = async () => {
    if (!manualUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const resp = await fetch(`/api/v1/analyses/${data.analysis_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cifraclub_url_override: manualUrl.trim() }),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.detail || "URL inválida");
      }
      const res = await resp.json();
      onUpdate({ ...data, recommendation: res.recommendation });
      setShowUrlInput(false);
      setManualUrl("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "URL do Cifra Club inválida");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(recommendation.whatsapp_share_text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${song.title} — Tom ${recommendation.recommended_key}`,
          text: recommendation.whatsapp_share_text,
        });
        return;
      } catch {
        // fallback clipboard
      }
    }
    await handleCopy();
  };

  return (
    <div className="rounded-3xl border border-white/10 bg-slate-900/80 backdrop-blur-xl p-6 shadow-2xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[11px] font-medium text-emerald-300 uppercase tracking-wider">
            Tom original: {song.original_key} ({song.vocal_range_notes[0]} – {song.vocal_range_notes[1]})
          </span>
          <h3 className="text-xl font-bold text-white mt-2 leading-snug">{song.title}</h3>
          <p className="text-sm text-slate-400">{song.artist}</p>
        </div>
        {recommendation.comfort_score !== null && (
          <div className="px-3.5 py-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-center shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-emerald-300">Conforto</div>
            <div className="font-display text-2xl text-emerald-400">{recommendation.comfort_score}%</div>
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-slate-950/90 border border-white/10 p-4 flex items-center justify-between gap-3">
        <button
          onClick={() => shiftKey(-1)}
          disabled={busy}
          aria-label="Descer 1 semitom"
          className="min-h-[46px] min-w-[68px] px-4 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-white font-semibold text-sm transition disabled:opacity-50"
        >
          -1 st
        </button>
        <div className="text-center">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Tom-Alvo Absoluto</div>
          <div className="font-display text-4xl text-white my-0.5">{recommendation.recommended_key}</div>
          <div className="text-xs text-slate-400">
            {recommendation.semitone_shift === 0
              ? "Tom original"
              : `${recommendation.semitone_shift > 0 ? "+" : ""}${recommendation.semitone_shift} semitons`}
          </div>
        </div>
        <button
          onClick={() => shiftKey(1)}
          disabled={busy}
          aria-label="Subir 1 semitom"
          className="min-h-[46px] min-w-[68px] px-4 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-white font-semibold text-sm transition disabled:opacity-50"
        >
          +1 st
        </button>
      </div>

      {recommendation.capo_suggestion && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 flex items-start gap-3">
          <Guitar className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <div className="font-semibold text-amber-300">
              Capo na {recommendation.capo_suggestion.fret}ª casa (formato de {recommendation.capo_suggestion.chord_shape})
            </div>
            <div className="text-xs text-amber-200/80 mt-0.5">{recommendation.capo_suggestion.reason}</div>
          </div>
        </div>
      )}

      <DangerZonesBar zones={recommendation.danger_zones} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {recommendation.cifraclub_url ? (
          <a
            href={recommendation.cifraclub_url}
            target="_blank"
            rel="noreferrer"
            className="min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold py-2.5 text-sm transition-colors duration-200"
          >
            <ExternalLink className="w-4 h-4" /> Abrir no Cifra Club
          </a>
        ) : (
          <button
            onClick={() => setShowUrlInput(true)}
            className="min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-medium py-2.5 text-sm transition"
          >
            Informar Link do Cifra Club
          </button>
        )}

        <button
          onClick={handleShare}
          className="min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition-colors duration-200"
        >
          <Share2 className="w-4 h-4" /> Enviar no WhatsApp
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-1">
        <button onClick={onOpenAcapella} className="min-h-[40px] flex items-center gap-1.5 hover:text-emerald-400 transition">
          <Mic className="w-3.5 h-3.5" /> Detectar tom ao vivo (à capella)
        </button>
        <div className="flex items-center gap-3">
          <button onClick={() => setShowUrlInput((v) => !v)} className="min-h-[40px] hover:text-white transition">
            Corrigir Cifra
          </button>
          <button onClick={handleCopy} className="min-h-[40px] flex items-center gap-1 hover:text-white transition">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copiado" : "Copiar cartão"}
          </button>
        </div>
      </div>

      {showUrlInput && (
        <div className="flex gap-2 pt-1">
          <input
            value={manualUrl}
            onChange={(e) => setManualUrl(e.target.value)}
            placeholder="https://www.cifraclub.com.br/artista/musica/"
            className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white"
          />
          <button
            onClick={applyManualUrl}
            disabled={busy}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
          >
            Aplicar
          </button>
        </div>
      )}

      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
};
