import { NextRequest, NextResponse } from "next/server";
import { verifyPreviewToken } from "@/lib/proxy-token";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!token) {
    return NextResponse.json({ detail: "Token obrigatório" }, { status: 400 });
  }

  let targetUrl: string;
  try {
    targetUrl = verifyPreviewToken(token);
  } catch (err: unknown) {
    return NextResponse.json({ detail: err instanceof Error ? err.message : "Token inválido" }, { status: 403 });
  }

  const upstream = await fetch(targetUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });

  if (!upstream.ok) {
    return NextResponse.json({ detail: "Falha ao baixar preview oficial" }, { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") || "";
  if (!contentType.startsWith("audio/")) {
    return NextResponse.json({ detail: "Tipo de conteúdo inválido" }, { status: 415 });
  }

  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) {
    return NextResponse.json({ detail: "Preview excede 2 MB" }, { status: 413 });
  }

  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=300",
    },
  });
}
