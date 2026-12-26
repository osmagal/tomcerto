"use client";

import React, { useEffect, useRef, useState } from "react";
import { PitchDetector } from "pitchy";
import { CheckCircle2, Mic, MicOff } from "lucide-react";
import { estimateVoiceType, hzToMidi, midiToNoteName } from "@/lib/music-theory";

export interface VocalProfileDTO {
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

interface Props {
  initialProfile: VocalProfileDTO | null;
  onSaved: (profile: VocalProfileDTO) => void;
}

export const VocalTuner: React.FC<Props> = ({ initialProfile, onSaved }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [listening, setListening] = useState(false);
  const [currentNote, setCurrentNote] = useState("--");
  const [currentMidi, setCurrentMidi] = useState<number | null>(null);
  const [clarity, setClarity] = useState(0);

  const [displayName, setDisplayName] = useState(initialProfile?.display_name || "Vocalista");
  const [instrument, setInstrument] = useState<VocalProfileDTO["preferred_instrument"]>(
    initialProfile?.preferred_instrument || "guitar"
  );
  const [lowMidi, setLowMidi] = useState(initialProfile?.comfort_min_midi || 48);
  const [highMidi, setHighMidi] = useState(initialProfile?.comfort_max_midi || 65);
  const [freeSamples, setFreeSamples] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopMic = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    ctxRef.current?.close();
    ctxRef.current = null;
    streamRef.current = null;
    setListening(false);
  };

  useEffect(() => () => stopMic(), []);

  const startMic = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 80;

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1100;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;

      source.connect(hp);
      hp.connect(lp);
      lp.connect(analyser);

      const detector = PitchDetector.forFloat32Array(analyser.fftSize);
      const buffer = new Float32Array(detector.inputLength);

      ctxRef.current = ctx;
      streamRef.current = stream;
      setListening(true);

      const tick = () => {
        analyser.getFloatTimeDomainData(buffer);
        const [pitch, pitchClarity] = detector.findPitch(buffer, ctx.sampleRate);
        if (pitchClarity > 0.85 && pitch >= 75 && pitch <= 1100) {
          const midi = Math.round(hzToMidi(pitch));
          setCurrentMidi(midi);
          setCurrentNote(midiToNoteName(midi));
          setClarity(Math.round(pitchClarity * 100));

          setStep((activeStep) => {
            if (activeStep === 1) setLowMidi((p) => Math.min(p, midi));
            if (activeStep === 2) setHighMidi((p) => Math.max(p, midi));
            if (activeStep === 3) setFreeSamples((p) => [...p.slice(-120), midi]);
            return activeStep;
          });
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao acessar microfone");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    stopMic();
    try {
      const sorted = [...freeSamples].sort((a, b) => a - b);
      const p10 = sorted.length >= 10 ? sorted[Math.floor(sorted.length * 0.1)] : lowMidi;
      const p90 = sorted.length >= 10 ? sorted[Math.floor(sorted.length * 0.9)] : highMidi;
      const comfortMin = Math.max(24, Math.min(lowMidi, p10));
      const comfortMax = Math.min(96, Math.max(highMidi, p90));

      const payload: VocalProfileDTO = {
        display_name: displayName,
        voice_type: estimateVoiceType(comfortMin, comfortMax),
        min_midi: Math.max(24, comfortMin - 3),
        max_midi: Math.min(96, comfortMax + 3),
        comfort_min_midi: comfortMin,
        comfort_max_midi: comfortMax,
        preferred_instrument: instrument,
      };

      const resp = await fetch("/api/v1/vocal-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.detail || "Erro ao salvar perfil");
      }
      const saved = (await resp.json()) as VocalProfileDTO;
      onSaved(saved);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-3xl border border-white/10 bg-slate-900/80 backdrop-blur-xl p-6 shadow-2xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Calibração Vocal</h2>
          <p className="text-xs text-slate-400">Passo {step} de 3 — Filtro vocal 80–1100 Hz no navegador</p>
        </div>
        <button
          onClick={listening ? stopMic : startMic}
          className={`min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
            listening ? "bg-rose-600 hover:bg-rose-500 text-white" : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          {listening ? "Parar Mic" : "Ativar Mic"}
        </button>
      </div>

      <div className="rounded-2xl bg-slate-950/90 border border-white/10 p-5 flex items-center justify-between">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-slate-400">Nota Detectada</span>
          <div className="font-display text-4xl text-emerald-400 mt-1">{currentNote}</div>
        </div>
        <div className="text-right">
          <span className="text-xs text-slate-400">Estabilidade</span>
          <div className="w-32 h-2.5 bg-slate-800 rounded-full overflow-hidden mt-2">
            <div className="h-full bg-emerald-500 transition-all duration-150" style={{ width: `${clarity}%` }} />
          </div>
          <span className="text-[11px] text-slate-500 block mt-1">{currentMidi ? `MIDI ${currentMidi}` : "Aguardando voz"}</span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
        <button
          onClick={() => setStep(1)}
          className={`min-h-[68px] p-3 rounded-2xl border transition ${
            step === 1 ? "border-emerald-500 bg-emerald-500/10" : "border-white/10 bg-slate-950/80 hover:border-white/20"
          }`}
        >
          <div className="font-semibold text-white">1. Grave</div>
          <div className="text-emerald-400 font-semibold mt-1">{midiToNoteName(lowMidi)}</div>
        </button>
        <button
          onClick={() => setStep(2)}
          className={`min-h-[68px] p-3 rounded-2xl border transition ${
            step === 2 ? "border-emerald-500 bg-emerald-500/10" : "border-white/10 bg-slate-950/80 hover:border-white/20"
          }`}
        >
          <div className="font-semibold text-white">2. Aguda</div>
          <div className="text-emerald-400 font-semibold mt-1">{midiToNoteName(highMidi)}</div>
        </button>
        <button
          onClick={() => setStep(3)}
          className={`min-h-[68px] p-3 rounded-2xl border transition ${
            step === 3 ? "border-emerald-500 bg-emerald-500/10" : "border-white/10 bg-slate-950/80 hover:border-white/20"
          }`}
        >
          <div className="font-semibold text-white">3. Livre</div>
          <div className="text-slate-400 mt-1">{freeSamples.length} amostras</div>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="vocal-name" className="text-xs text-slate-400 block mb-1.5">Seu Nome</label>
          <input
            id="vocal-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-white/10 px-3.5 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label htmlFor="vocal-inst" className="text-xs text-slate-400 block mb-1.5">Instrumento Padrão</label>
          <select
            id="vocal-inst"
            value={instrument}
            onChange={(e) => setInstrument(e.target.value as VocalProfileDTO["preferred_instrument"])}
            className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-white/10 px-3.5 py-2 text-sm text-white"
          >
            <option value="guitar">Violão / Guitarra</option>
            <option value="keyboard">Teclado / Piano</option>
            <option value="bass">Contrabaixo</option>
            <option value="ukulele">Ukulele</option>
          </select>
        </div>
      </div>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition disabled:opacity-50"
      >
        <CheckCircle2 className="w-4 h-4" />
        {saving ? "Salvando..." : "Salvar Tessitura Vocal"}
      </button>
    </div>
  );
};
