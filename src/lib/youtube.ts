const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

const NOISE_PATTERNS = [
  /\((?:ao vivo|live|clipe oficial|official video|official music video|lyric video|letra|áudio oficial|official audio|4k|hd|acústico|acoustic|medley|cover|playback)[^)]*\)/gi,
  /\[(?:ao vivo|live|clipe oficial|official video|official music video|lyric video|letra|4k|hd|acústico|acoustic|medley|cover|playback)[^\]]*\]/gi,
  /\b(?:ao vivo|clipe oficial|official video|lyric video|4k remaster|remastered)\b/gi,
  /\b(?:feat\.?|ft\.?)\s+[^-([\]]+/gi,
  /@[a-zA-Z0-9_.-]+/g,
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

  const sep = cleaned.includes(" - ") ? " - " : cleaned.includes(" – ") ? " – " : null;
  if (sep) {
    const [left, ...rest] = cleaned.split(sep);
    const right = rest.join(sep).replace(/,\s*$/, "").trim();
    const leftClean = left.replace(/,\s*$/, "").trim();
    const ch = (channelName || "").replace(" - Topic", "").trim().toLowerCase();

    // Em vídeos brasileiros ("Música - Artista"), se o canal bater com o lado direito, inverte
    if (ch && right.toLowerCase().includes(ch) && !leftClean.toLowerCase().includes(ch)) {
      return { artist: right.split(",")[0].trim(), title: leftClean };
    }
    return { artist: leftClean.split(",")[0].trim(), title: right };
  }

  const fallbackArtist = (channelName || "Artista Desconhecido").replace(" - Topic", "").trim();
  return { artist: fallbackArtist, title: cleaned || rawTitle.trim() };
}

export async function fetchYoutubeOEmbed(videoId: string): Promise<{ rawTitle: string; authorName: string }> {
  if (!YOUTUBE_ID_REGEX.test(videoId)) throw new Error("video_id inválido");
  const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;

  for (const endpoint of [
    `https://www.youtube.com/oembed?url=${encodeURIComponent(ytUrl)}&format=json`,
    `https://noembed.com/embed?url=${encodeURIComponent(ytUrl)}`,
  ]) {
    try {
      const resp = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
      if (resp.ok) {
        const data = (await resp.json()) as { title?: string; author_name?: string };
        if (data.title) {
          return {
            rawTitle: data.title,
            authorName: data.author_name || "Artista Desconhecido",
          };
        }
      }
    } catch {
      // tenta próximo endpoint
    }
  }

  return { rawTitle: `Música ${videoId}`, authorName: "Artista Desconhecido" };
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
