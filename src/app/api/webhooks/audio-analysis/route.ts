import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export async function POST(req: NextRequest) {
  const secret = process.env.REPLICATE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ detail: "Webhook não configurado" }, { status: 501 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("webhook-signature") || req.headers.get("x-hub-signature-256") || "";
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

  const sigHex = signature.replace(/^sha256=/, "");
  if (!sigHex || sigHex.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sigHex), Buffer.from(expected))) {
    return NextResponse.json({ detail: "Assinatura HMAC inválida" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody) as {
    id: string;
    status: string;
    output?: {
      detected_key: string;
      key_confidence: number;
      vocal_min_midi: number;
      vocal_max_midi: number;
      vocal_p10_midi: number;
      vocal_median_midi: number;
      vocal_p90_midi: number;
      melody_contour: number[][];
    };
  };

  const admin = getSupabaseAdmin();
  const { data: job } = await admin
    .from("processing_jobs")
    .select("*")
    .eq("external_job_id", payload.id)
    .maybeSingle();

  if (!job) return NextResponse.json({ ok: true });

  if (payload.status === "succeeded" && payload.output) {
    await admin
      .from("songs_cache")
      .update({
        ...payload.output,
        analysis_source: "replicate_webhook",
        status: "completed",
      })
      .eq("id", job.song_id);

    await admin.from("processing_jobs").update({ stage: "done", progress: 100 }).eq("id", job.id);
  } else if (payload.status === "failed") {
    await admin.from("processing_jobs").update({ stage: "failed", progress: 100 }).eq("id", job.id);
  }

  return NextResponse.json({ ok: true });
}
