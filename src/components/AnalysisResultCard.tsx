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
    <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-xs font-medium text-emerald-400 uppercase tracking-wider">
            Tom original: {song.original_key} ({song.vocal_range_notes[0]} – {song.vocal_range_notes[1]})
          </span>
          <h3 className="text-xl font-bold text-white mt-0.5">{song.title}</h3>
          <p className="text-sm text-slate-400">{song.artist}</p>
        </div>
        {recommendation.comfort_score !== null && (
          <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-center shrink-0">
            <div className="text-xs text-emerald-300">Conforto</div>
            <div className="text-lg font-bold text-emerald-400">{recommendation.comfort_score}%</div>
          </div>
        )}
      </div>

      <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex items-center justify-between">
        <button
          onClick={() => shiftKey(-1)}
          disabled={busy}
          className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm disabled:opacity-50"
        >
          -1 st
        </button>
        <div className="text-center">
          <div className="text-xs text-slate-400">Tom-Alvo Absoluto</div>
          <div className="text-3xl font-extrabold text-white">{recommendation.recommended_key}</div>
          <div className="text-xs text-slate-500">
            {recommendation.semitone_shift === 0
              ? "Tom original"
              : `${recommendation.semitone_shift > 0 ? "+" : ""}${recommendation.semitone_shift} semitons`}
          </div>
        </div>
        <button
          onClick={() => shiftKey(1)}
          disabled={busy}
          className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm disabled:opacity-50"
        >
          +1 st
        </button>
      </div>

      {recommendation.capo_suggestion && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex items-start gap-3">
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

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {recommendation.cifraclub_url ? (
          <a
            href={recommendation.cifraclub_url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold py-2.5 text-sm transition"
          >
            <ExternalLink className="w-4 h-4" /> Abrir no Cifra Club
          </a>
        ) : (
          <button
            onClick={() => setShowUrlInput(true)}
            className="flex items-center justify-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-medium py-2.5 text-sm"
          >
            Informar Link do Cifra Club
          </button>
        )}

        <button
          onClick={handleShare}
          className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition"
        >
          <Share2 className="w-4 h-4" /> Enviar no WhatsApp
        </button>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
        <button onClick={onOpenAcapella} className="flex items-center gap-1.5 hover:text-emerald-400 transition">
          <Mic className="w-3.5 h-3.5" /> Detectar tom ao vivo (à capella)
        </button>
        <div className="flex items-center gap-3">
          <button onClick={() => setShowUrlInput((v) => !v)} className="hover:text-white">
            Corrigir Cifra
          </button>
          <button onClick={handleCopy} className="flex items-center gap-1 hover:text-white">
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
            className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
          />
          <button
            onClick={applyManualUrl}
            disabled={busy}
            className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
          >
            Aplicar
          </button>
        </div>
      )}

      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
};
