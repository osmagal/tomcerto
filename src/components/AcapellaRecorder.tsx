"use client";

import React, { useRef, useState } from "react";
import { PitchDetector } from "pitchy";
import { Mic, Square, X } from "lucide-react";
import { hzToMidi, transposeKey } from "@/lib/music-theory";

interface Props {
  analysisId: string;
  originalKey: string;
  songContour: number[][];
  onClose: () => void;
  onMatched: (updatedRecommendation: any) => void;
}

export const AcapellaRecorder: React.FC<Props> = ({
  analysisId,
  originalKey,
  songContour,
  onClose,
  onMatched,
}) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const samplesRef = useRef<number[]>([]);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const startRecording = async () => {
    setError(null);
    samplesRef.current = [];
    setSeconds(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const detector = PitchDetector.forFloat32Array(analyser.fftSize);
      const buf = new Float32Array(detector.inputLength);

      ctxRef.current = ctx;
      streamRef.current = stream;
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);

      let lastPush = 0;
      const tick = (now: number) => {
        analyser.getFloatTimeDomainData(buf);
        const [pitch, clarity] = detector.findPitch(buf, ctx.sampleRate);
        if (clarity > 0.82 && pitch >= 80 && pitch <= 1100 && now - lastPush >= 240) {
          samplesRef.current.push(Math.round(hzToMidi(pitch) * 10) / 10);
          lastPush = now;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao acessar microfone");
    }
  };

  const stopAndMatch = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    ctxRef.current?.close();
    setRecording(false);
    setLoading(true);

    const worker = new Worker(new URL("../workers/dtw-matcher.worker.ts", import.meta.url));
    worker.onmessage = async (ev) => {
      worker.terminate();
      if (ev.data.error) {
        setError(ev.data.error);
        setLoading(false);
        return;
      }

      try {
        const detectedKey = transposeKey(originalKey, ev.data.semitone_shift);
        const resp = await fetch(`/api/v1/analyses/${analysisId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ custom_key: detectedKey, analysis_mode: "live_acapella" }),
        });
        if (!resp.ok) throw new Error("Erro ao salvar tom detectado");
        const data = await resp.json();
        onMatched(data.recommendation);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Erro ao atualizar análise");
      } finally {
        setLoading(false);
      }
    };

    worker.postMessage({
      singerMidi: samplesRef.current,
      songContour,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">Modo Ensaio À Capella (Local)</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-sm text-slate-300">
          Cante de 10 a 15 segundos da música. O alinhamento DTW roda 100% no seu navegador sem enviar áudio para o servidor.
        </p>

        <div className="rounded-xl bg-slate-950 border border-slate-800 p-5 text-center">
          <div className="text-3xl font-mono font-bold text-emerald-400">{seconds}s</div>
          <div className="text-xs text-slate-500 mt-1">{recording ? "Captando melodia..." : "Pronto"}</div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        {!recording ? (
          <button
            onClick={startRecording}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-3 text-sm"
          >
            <Mic className="w-4 h-4" /> {loading ? "Alinhando DTW..." : "Começar a Cantar"}
          </button>
        ) : (
          <button
            onClick={stopAndMatch}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold py-3 text-sm"
          >
            <Square className="w-4 h-4" /> Parar e Detectar Tom
          </button>
        )}
      </div>
    </div>
  );
};
