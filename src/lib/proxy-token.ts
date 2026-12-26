import crypto from "node:crypto";

const DEFAULT_SECRET = "tomcerto-dev-hmac-secret-change-in-prod";

function getSecret(): string {
  return process.env.AUDIO_PROXY_HMAC_SECRET || process.env.SUPABASE_JWT_SECRET || DEFAULT_SECRET;
}

export function isAllowedPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "audio-ssl.itunes.apple.com" || /^[a-z0-9-]+\.mzstatic\.com$/.test(host)) return true;
  if (/^cdn[a-z0-9-]*\.dzcdn\.net$/.test(host)) return true;
  return false;
}

export function signPreviewToken(previewUrl: string, ttlSec = 300): string {
  const parsed = new URL(previewUrl);
  if (parsed.protocol !== "https:" || !isAllowedPreviewHost(parsed.hostname)) {
    throw new Error(`Host de preview não permitido: ${parsed.hostname}`);
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = Buffer.from(JSON.stringify({ url: previewUrl, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPreviewToken(token: string): string {
  const parts = token.split(".");
  if (parts.length !== 2) throw new Error("Token inválido");
  const [payload, sig] = parts;

  const expectedSig = crypto.createHmac("sha256", getSecret()).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error("Assinatura inválida");
  }

  const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { url: string; exp: number };
  if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Token expirado");
  }

  const parsed = new URL(decoded.url);
  if (parsed.protocol !== "https:" || !isAllowedPreviewHost(parsed.hostname)) {
    throw new Error("Domínio de preview bloqueado");
  }
  return decoded.url;
}
