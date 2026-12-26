"use client";

import React, { useEffect, useState } from "react";
import { Cpu } from "lucide-react";

export interface ClientAnalysisMetadata {
  youtube_video_id: string;
  raw_title: string;
  normalized_artist: string;
  normalized_title: string;
  cifraclub_url: string | null;
  cifraclub_verified: boolean;
  preview_audio_url: string | null;
  preview_proxy_url: string | null;
}

interface Props {
  metadata: ClientAnalysisMetadata;
  instrument: string;
  onCompleted: (result: any) => void;
  onError: (msg: string) => void;
}

export const BrowserAnalyzerProgress: React.FC<Props> = ({ metadata, instrument, onCompleted, onError }) => {
  const [stage, setStage] = useState("Baixando preview oficial de 30s...");
  const [progress, setProgress] = useState(20);

  useEffect(() => {
    let cancelled = false;
    let worker: Worker | null = null;

    async function run() {
      if (!metadata.preview_proxy_url) {
        onError(
          `Preview oficial não encontrado para "${metadata.normalized_title} — ${metadata.normalized_artist}".`
        );
        return;
      }

      try {
        const resp = await fetch(metadata.preview_proxy_url);
        if (!resp.ok) throw new Error("Falha ao baixar áudio via proxy");
        const arrayBuf = await resp.arrayBuffer();

        if (cancelled) return;
        setStage("Isolando voz (Mid-Side + 80–1100 Hz)...");
        setProgress(50);

        const ctx = new AudioContext();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        await ctx.close();

        // Extração mono Mid (L+R)/2 + filtro passa-banda vocal (140–1050 Hz) via OfflineAudioContext
        const offline = new OfflineAudioContext(1, decoded.length, decoded.sampleRate);
        const src = offline.createBufferSource();
        const monoBuf = offline.createBuffer(1, decoded.length, decoded.sampleRate);
        const left = decoded.getChannelData(0);
        const right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left;
        const ch0 = monoBuf.getChannelData(0);
        for (let i = 0; i < left.length; i++) {
          ch0[i] = (left[i] + right[i]) * 0.5;
        }
        src.buffer = monoBuf;

        const hp = offline.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 140;

        const lp = offline.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1050;

        src.connect(hp);
        hp.connect(lp);
        lp.connect(offline.destination);
        src.start(0);
        const filtered = await offline.startRendering();
        const mono = filtered.getChannelData(0);

        if (cancelled) return;
        setStage("Analisando curva melódica no navegador...");
        setProgress(75);

        worker = new Worker(new URL("../workers/song-analyzer.worker.ts", import.meta.url));
        worker.onmessage = async (ev) => {
          if (cancelled) return;
          if (ev.data.error) {
            onError(ev.data.error);
            return;
          }

          setStage("Calculando tom ideal e salvando cache global...");
          setProgress(92);

          const saveResp = await fetch(`/api/v1/songs/${metadata.youtube_video_id}/contour`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              raw_title: metadata.raw_title,
              normalized_artist: metadata.normalized_artist,
              normalized_title: metadata.normalized_title,
              cifraclub_url: metadata.cifraclub_url,
              cifraclub_verified: metadata.cifraclub_verified,
              preview_audio_url: metadata.preview_audio_url,
              preferred_instrument: instrument,
              allow_capo: true,
              ...ev.data,
            }),
          });

          if (!saveResp.ok) {
            const err = await saveResp.json().catch(() => ({}));
            onError(err.detail || "Erro ao salvar contorno melódico");
            return;
          }
          const finalData = await saveResp.json();
          onCompleted(finalData);
        };

        worker.postMessage({ samples: mono, sampleRate: decoded.sampleRate });
      } catch (err: unknown) {
        if (!cancelled) onError(err instanceof Error ? err.message : "Erro na análise local");
      }
    }

    run();
    return () => {
      cancelled = true;
      worker?.terminate();
    };
  }, [metadata.youtube_video_id]);

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-300">
        <span className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-emerald-400 animate-pulse" /> {stage}
        </span>
        <span>{progress}%</span>
      </div>
      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
        <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${progress}%` }} />
      </div>
      <p className="text-[11px] text-slate-500">
        Processamento 100% local no seu dispositivo (zero fila de servidor).
      </p>
    </div>
  );
};
