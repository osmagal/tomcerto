const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

const NOISE_PATTERNS = [
  /\((?:ao vivo|live|clipe oficial|official video|official music video|lyric video|letra|áudio oficial|official audio|4k|hd|acústico|acoustic)[^)]*\)/gi,
  /\[(?:ao vivo|live|clipe oficial|official video|official music video|lyric video|letra|4k|hd|acústico|acoustic)[^\]]*\]/gi,
  /\b(?:ao vivo|clipe oficial|official video|lyric video|4k remaster|remastered)\b/gi,
  /\b(?:feat\.?|ft\.?)\s+[^-([\]]+/gi,
];

export function extractYoutubeVideoId(url: string): string {
  const parsed = new URL(url.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL do YouTube deve usar http ou https");
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    throw new Error(`Domínio não suportado: ${host}`);
  }

  let videoId: string | null = null;
  if (host === "youtu.be") {
    const parts = parsed.pathname.split("/").filter(Boolean);
    videoId = parts[0] || null;
  } else if (parsed.pathname === "/watch") {
    videoId = parsed.searchParams.get("v");
  } else if (
    parsed.pathname.startsWith("/shorts/") ||
    parsed.pathname.startsWith("/embed/") ||
    parsed.pathname.startsWith("/live/")
  ) {
    const parts = parsed.pathname.split("/").filter(Boolean);
    videoId = parts[1] || null;
  }

  if (!videoId || !YOUTUBE_ID_REGEX.test(videoId)) {
    throw new Error("Não foi possível extrair um video_id válido do YouTube");
  }
  return videoId;
}

export function normalizeTitle(rawTitle: string, channelName?: string | null): { artist: string; title: string } {
  let cleaned = rawTitle.trim();
  for (const pat of NOISE_PATTERNS) {
    cleaned = cleaned.replace(pat, "");
  }
  cleaned = cleaned.replace(/\s{2,}/g, " ").replace(/^[\s\-|•]+|[\s\-|•]+$/g, "");

  if (cleaned.includes(" - ")) {
    const [artist, ...rest] = cleaned.split(" - ");
    return { artist: artist.trim(), title: rest.join(" - ").trim() };
  }
  if (cleaned.includes(" – ")) {
    const [artist, ...rest] = cleaned.split(" – ");
    return { artist: artist.trim(), title: rest.join(" – ").trim() };
  }

  const fallbackArtist = (channelName || "Artista Desconhecido").replace(" - Topic", "").trim();
  return { artist: fallbackArtist, title: cleaned || rawTitle.trim() };
}

export async function fetchYoutubeOEmbed(videoId: string): Promise<{ rawTitle: string; authorName: string }> {
  if (!YOUTUBE_ID_REGEX.test(videoId)) throw new Error("video_id inválido");
  const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
  const resp = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
  if (!resp.ok) {
    return { rawTitle: `Música ${videoId}`, authorName: "Artista Desconhecido" };
  }
  const data = (await resp.json()) as { title?: string; author_name?: string };
  return {
    rawTitle: data.title || `Música ${videoId}`,
    authorName: data.author_name || "Artista Desconhecido",
  };
}

export function validateCifraClubUrl(url: string): string {
  const parsed = new URL(url.trim());
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "www.cifraclub.com.br") {
    throw new Error("URL do Cifra Club deve começar com https://www.cifraclub.com.br/");
  }
  if (!parsed.pathname || parsed.pathname === "/") {
    throw new Error("URL do Cifra Club incompleta");
  }
  return parsed.toString();
}
