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
  const firstSong = title.split(/[+/]/)[0].trim();
  const aSlug = slugify(artist);
  const tSlug = slugify(firstSong);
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

async function searchItunesAndDeezer(queryText: string): Promise<string | null> {
  const term = encodeURIComponent(queryText.trim());
  if (!term) return null;

  try {
    const itunesResp = await fetch(
      `https://itunes.apple.com/search?term=${term}&country=BR&media=music&limit=5`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (itunesResp.ok) {
      const data = (await itunesResp.json()) as { results?: Array<{ previewUrl?: string }> };
      const preview = data.results?.find((r) => r.previewUrl)?.previewUrl;
      if (preview) return preview;
    }
  } catch {
    // tenta iTunes global e Deezer
  }

  try {
    const itunesGlobal = await fetch(
      `https://itunes.apple.com/search?term=${term}&media=music&limit=5`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (itunesGlobal.ok) {
      const data = (await itunesGlobal.json()) as { results?: Array<{ previewUrl?: string }> };
      const preview = data.results?.find((r) => r.previewUrl)?.previewUrl;
      if (preview) return preview;
    }
  } catch {
    // tenta Deezer
  }

  try {
    const deezerResp = await fetch(`https://api.deezer.com/search?q=${term}&limit=3`, {
      signal: AbortSignal.timeout(4000),
    });
    if (deezerResp.ok) {
      const data = (await deezerResp.json()) as { data?: Array<{ preview?: string }> };
      const preview = data.data?.find((r) => r.preview)?.preview;
      if (preview) return preview;
    }
  } catch {
    // segue para próximo fallback
  }

  return null;
}

export async function findOfficialPreviewUrl(artist: string, title: string): Promise<string | null> {
  const firstSong = title.split(/[+/]/)[0].trim();
  const queries = Array.from(
    new Set(
      [
        `${artist} ${title}`.trim(),
        `${firstSong} ${artist}`.trim(),
        firstSong,
      ].filter((q) => q.length >= 3)
    )
  );

  for (const q of queries) {
    const found = await searchItunesAndDeezer(q);
    if (found) return found;
  }

  return null;
}
