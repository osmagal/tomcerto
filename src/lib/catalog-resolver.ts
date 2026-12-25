function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");
}

export async function resolveCifraClubCanonicalUrl(
  artist: string,
  title: string
): Promise<{ url: string | null; verified: boolean }> {
  const aSlug = slugify(artist);
  const tSlug = slugify(title);
  if (!aSlug || !tSlug) return { url: null, verified: false };

  const candidate = `https://www.cifraclub.com.br/${aSlug}/${tSlug}/`;
  try {
    const resp = await fetch(candidate, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(4000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; TomCerto/2.0)" },
    });
    if (resp.ok && resp.url.includes("cifraclub.com.br")) {
      return { url: resp.url.split("?")[0], verified: true };
    }
  } catch {
    // fallback para URL candidata
  }
  return { url: candidate, verified: false };
}

export async function findOfficialPreviewUrl(artist: string, title: string): Promise<string | null> {
  const term = encodeURIComponent(`${artist} ${title}`.trim());

  // 1. Tenta iTunes Search API (previews AAC/M4A oficiais de 30s)
  try {
    const itunesResp = await fetch(`https://itunes.apple.com/search?term=${term}&media=music&limit=3`, {
      signal: AbortSignal.timeout(4500),
    });
    if (itunesResp.ok) {
      const data = (await itunesResp.json()) as { results?: Array<{ previewUrl?: string }> };
      const preview = data.results?.find((r) => r.previewUrl)?.previewUrl;
      if (preview) return preview;
    }
  } catch {
    // tenta Deezer
  }

  // 2. Fallback: Deezer API (previews MP3 oficiais de 30s)
  try {
    const deezerResp = await fetch(`https://api.deezer.com/search?q=${term}&limit=3`, {
      signal: AbortSignal.timeout(4500),
    });
    if (deezerResp.ok) {
      const data = (await deezerResp.json()) as { data?: Array<{ preview?: string }> };
      const preview = data.data?.find((r) => r.preview)?.preview;
      if (preview) return preview;
    }
  } catch {
    // sem preview disponível
  }

  return null;
}
