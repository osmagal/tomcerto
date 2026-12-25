"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import type { DangerZone } from "@/lib/music-theory";

function formatTimeSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export const DangerZonesBar: React.FC<{ zones: DangerZone[] }> = ({ zones }) => {
  if (!zones || zones.length === 0) return null;
  return (
    <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3.5 space-y-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-rose-300 uppercase">
        <AlertTriangle className="w-4 h-4" /> Zonas de Perigo Vocal ({zones.length})
      </div>
      <div className="flex flex-wrap gap-2">
        {zones.map((z, i) => (
          <span
            key={i}
            className="text-xs px-2.5 py-1 rounded-lg bg-rose-950/70 border border-rose-500/30 text-rose-200"
          >
            {formatTimeSec(z.start_sec)}–{formatTimeSec(z.end_sec)} · Pico {z.peak_note}
          </span>
        ))}
      </div>
    </div>
  );
};
