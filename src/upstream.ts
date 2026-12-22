import type { CatalogToggleKey } from "./config";
import {
  getLeagueLogoCode,
  getTeamIndex,
  lookupTeamVisual,
  resolveEspnEventMeta,
  type SportDomain,
  type TeamIndex,
} from "./espn";
import {
  TOP_FOOTBALL_CLUBS,
  cleanRawNoise,
  clubMonogram,
  formatShortDate,
  isBoxing,
  isUfcOrMma,
  isWrestling,
  parseBasketballMatch,
  parseCombatEvent,
  parseFootballMatch,
  parseGridironMatch,
  parseHockeyMatch,
  parseMotorsportSession,
  splitMatchup,
} from "./parser";
import type { PosterTheme, StremioManifest, StremioMeta, StremioStream, StremioVideo } from "./types";

export interface RuntimeConfig {
  sportsReplayBase?: string;
  sportsAioBase?: string;
  origin: string;
  httpOnly: boolean;
  excludeWrestling: boolean;
  enabledCatalogs: Set<CatalogToggleKey>;
  cacheTtlSeconds: number;
}

const FETCH_TIMEOUT_MS = 8500;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const SAFE_SERIES_ID_RE = /^[a-z0-9._-]{2,48}$/i;

export interface ArtUrlSpec {
  theme: PosterTheme;
  badge: string;
  topLine: string;
  bottomLine?: string;
  date?: string;
  pill?: string;
  footer?: string;
  monogram1?: string;
  monogram2?: string;
  crest1Code?: string;
  crest2Code?: string;
  color1?: string;
  color2?: string;
  leagueLogoCode?: string;
}

function buildArtParams(spec: ArtUrlSpec): URLSearchParams {
  const params = new URLSearchParams();
  params.set("t", spec.theme);
  params.set("b", spec.badge.slice(0, 24));
  params.set("l1", spec.topLine.slice(0, 64));
  if (spec.bottomLine) params.set("l2", spec.bottomLine.slice(0, 64));
  if (spec.date) params.set("d", spec.date.slice(0, 20));
  if (spec.pill) params.set("p", spec.pill.slice(0, 20));
  if (spec.footer) params.set("f", spec.footer.slice(0, 30));
  if (spec.monogram1) params.set("m1", spec.monogram1.slice(0, 3));
  if (spec.monogram2) params.set("m2", spec.monogram2.slice(0, 3));
  if (spec.crest1Code) params.set("c1", spec.crest1Code);
  if (spec.crest2Code) params.set("c2", spec.crest2Code);
  if (spec.color1) params.set("h1", spec.color1);
  if (spec.color2) params.set("h2", spec.color2);
  if (spec.leagueLogoCode) params.set("lg", spec.leagueLogoCode);
  params.set("v", "6");
  return params;
}

export function buildPosterAndBannerUrls(
  origin: string,
  spec: ArtUrlSpec,
): { poster: string; background: string } {
  const qs = buildArtParams(spec).toString();
  return {
    poster: `${origin}/api/v1/poster.png?${qs}`,
    background: `${origin}/api/v1/banner.png?${qs}`,
  };
}

function encodeB64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeB64Url(s: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(s)) return null;
  try {
    const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function buildUpstreamUrl(base: string, resourcePath: string): string {
  const u = new URL(base);
  const basePath = u.pathname.replace(/\/+$/, "");
  u.pathname = `${basePath}${resourcePath.startsWith("/") ? resourcePath : `/${resourcePath}`}`;
  return u.toString();
}

async function hashShort(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Fetches JSON from an upstream manifest with strict redirect blocking, response size caps,
 * and optional short-lived edge caching (never used for personalized stream payloads).
 */
async function fetchJsonSafe<T>(
  url: string,
  cacheTag: string,
  ttlSeconds: number,
  ctx: ExecutionContext,
): Promise<T | null> {
  const cache = caches.default;
  let cacheReq: Request | null = null;

  if (ttlSeconds > 0) {
    const scopedHash = await hashShort(url);
    cacheReq = new Request(
      `https://cache.opensports.internal/v2/${encodeURIComponent(cacheTag)}/${scopedHash}`,
    );
    const cached = await cache.match(cacheReq);
    if (cached) {
      try {
        return (await cached.json()) as T;
      } catch {
        // fall through
      }
    }
  }

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "OpenSports/0.1" },
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const cl = Number(res.headers.get("content-length") || "0");
    if (cl > MAX_JSON_BYTES) return null;
    const text = await res.text();
    if (text.length > MAX_JSON_BYTES) return null;

    const data = JSON.parse(text) as T;
    if (ttlSeconds > 0 && cacheReq) {
      ctx.waitUntil(
        cache.put(
          cacheReq,
          new Response(text, {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": `public, max-age=${ttlSeconds}`,
            },
          }),
        ),
      );
    }
    return data;
  } catch {
    return null;
  }
}

interface CatalogPayload {
  metas?: StremioMeta[];
}
interface MetaPayload {
  meta?: StremioMeta;
}
interface StreamPayload {
  streams?: StremioStream[];
}

export interface DiscoveredUpstreamCatalogs {
  fightingCatalogId?: string;
  fightingHasUfcGenre: boolean;
  formulioSeriesCatalogId?: string;
}

/**
 * Dynamically discovers real catalog IDs from a user's upstream manifest.json
 * (works with direct MediaFusion, direct Formulio, OR any user's AIOStreams instance
 * without hardcoding personal catalog ID hashes).
 */
export async function discoverUpstreamCatalogs(
  baseUrl: string,
  ctx: ExecutionContext,
): Promise<DiscoveredUpstreamCatalogs> {
  const manifest = await fetchJsonSafe<StremioManifest>(
    buildUpstreamUrl(baseUrl, "/manifest.json"),
    "discover:manifest",
    3600,
    ctx,
  );
  const catalogs = manifest?.catalogs ?? [];

  const fightingCat = catalogs.find(
    (c) =>
      c.type === "movie" &&
      (c.id === "fighting" || c.id.endsWith(".fighting") || /\bfighting\b|\bufc\b/i.test(c.name)),
  );
  const fightingHasUfcGenre = Boolean(
    fightingCat?.extra?.some(
      (e) => e.name === "genre" && (e.options ?? []).some((o) => o.toLowerCase() === "ufc"),
    ),
  );
  const formulioCat = catalogs.find(
    (c) =>
      c.type === "series" &&
      (c.id === "formulio-series" ||
        c.id.endsWith(".formulio-series") ||
        /\bformulio\b|\bformula\s+1\b/i.test(c.name)),
  );

  return {
    fightingCatalogId: fightingCat?.id,
    fightingHasUfcGenre,
    formulioSeriesCatalogId: formulioCat?.id,
  };
}

function buildMatchArt(
  cfg: RuntimeConfig,
  teamIndex: TeamIndex,
  opts: {
    theme: PosterTheme;
    league: string;
    topLine: string;
    bottomLine?: string;
    date?: string;
    footer: string;
  },
): { poster: string; background: string } {
  const t1 = lookupTeamVisual(teamIndex, opts.topLine);
  const t2 = opts.bottomLine ? lookupTeamVisual(teamIndex, opts.bottomLine) : null;
  return buildPosterAndBannerUrls(cfg.origin, {
    theme: opts.theme,
    badge: opts.league,
    topLine: opts.topLine,
    bottomLine: opts.bottomLine,
    date: opts.date,
    footer: opts.footer,
    monogram1: clubMonogram(opts.topLine),
    monogram2: opts.bottomLine ? clubMonogram(opts.bottomLine) : undefined,
    crest1Code: t1?.logoCode,
    crest2Code: t2?.logoCode,
    color1: t1?.color,
    color2: t2?.color,
    leagueLogoCode: getLeagueLogoCode(opts.league),
  });
}

function buildUfcArt(
  cfg: RuntimeConfig,
  p: { cleanTitle: string; league: string; date: string; cardSegment?: string },
): { poster: string; background: string } {
  const pill = p.cardSegment ?? "FULL EVENT";
  const headline = p.cleanTitle
    .replace(/\s*\(\s*(early\s+prelims|prelims|main\s+card|fr)\s*\)\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return buildPosterAndBannerUrls(cfg.origin, {
    theme: "ufc",
    badge: p.league,
    topLine: headline || p.cleanTitle,
    pill,
    date: p.date || undefined,
    leagueLogoCode: "lg/ufc",
    footer: "OPENSPORTS · FULL EVENT",
  });
}

function parseSortableIsoTs(iso?: string): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

export async function getFootballCatalog(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  genre?: string,
): Promise<StremioMeta[]> {
  if (!cfg.sportsReplayBase) return [];
  const [raw, soccerIdx] = await Promise.all([
    fetchJsonSafe<CatalogPayload>(
      buildUpstreamUrl(cfg.sportsReplayBase, "/catalog/movie/soccer.json"),
      "sr:soccer",
      cfg.cacheTtlSeconds,
      ctx,
    ),
    getTeamIndex("soccer", ctx),
  ]);
  const metas = raw?.metas ?? [];
  const parsedList = metas.map((m) => {
    const p = parseFootballMatch(m.name, m.releaseInfo);
    const { poster, background } = buildMatchArt(cfg, soccerIdx, {
      theme: p.theme,
      league: p.league,
      topLine: p.home ?? p.cleanTitle,
      bottomLine: p.away,
      date: p.date || undefined,
      footer: "OPENSPORTS · FULL MATCH",
    });
    return {
      meta: {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster" as const,
        releaseInfo: p.date || undefined,
        description: p.description,
        genres: [p.league, "Football"],
      },
      league: p.league,
      sortTs: parseSortableIsoTs(p.isoDate),
      priority: p.priority,
    };
  });

  parsedList.sort((a, b) => {
    if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
    return b.priority - a.priority;
  });

  const normalizedGenre = (genre ?? "").trim().toLowerCase();
  if (!normalizedGenre || normalizedGenre === "all") return parsedList.map((x) => x.meta);
  if (normalizedGenre === "cups") {
    return parsedList.filter((x) => /cup|copa|pokal|coupe/i.test(x.league)).map((x) => x.meta);
  }
  return parsedList.filter((x) => x.league.toLowerCase().includes(normalizedGenre)).map((x) => x.meta);
}

export async function getFootballClubsCatalog(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
): Promise<StremioMeta[]> {
  if (!cfg.sportsReplayBase) return [];
  const [raw, soccerIdx] = await Promise.all([
    fetchJsonSafe<CatalogPayload>(
      buildUpstreamUrl(cfg.sportsReplayBase, "/catalog/series/soccer_teams.json"),
      "sr:soccer_teams",
      cfg.cacheTtlSeconds,
      ctx,
    ),
    getTeamIndex("soccer", ctx),
  ]);
  const metas = raw?.metas ?? [];
  const topLower = TOP_FOOTBALL_CLUBS.map((c) => c.toLowerCase());

  const mapped = metas.map((m) => {
    const lowerName = m.name.trim().toLowerCase();
    // Exact match only so "Inter Miami" / "Barcelona SC" aren't ranked as top European clubs
    const rankIdx = topLower.findIndex((t) => lowerName === t);
    const vis = lookupTeamVisual(soccerIdx, m.name);
    const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
      theme: "club",
      badge: "FOOTBALL CLUB",
      topLine: m.name,
      monogram1: clubMonogram(m.name),
      crest1Code: vis?.logoCode,
      color1: vis?.color,
      pill: "RECENT MATCHES",
      footer: "OPENSPORTS · CLUB REPLAYS",
    });
    return {
      rank: rankIdx === -1 ? 999 : rankIdx,
      meta: {
        id: m.id,
        type: "series",
        name: m.name,
        poster,
        background,
        posterShape: "poster" as const,
        description: `${m.name} — Recent full-match replays.`,
        genres: ["Football Clubs"],
      },
    };
  });

  mapped.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.meta.name.localeCompare(b.meta.name)));
  return mapped.map((x) => x.meta);
}

export async function getUfcCatalog(cfg: RuntimeConfig, ctx: ExecutionContext): Promise<StremioMeta[]> {
  let mfUfc: CatalogPayload | null = null;
  if (cfg.sportsAioBase) {
    const disc = await discoverUpstreamCatalogs(cfg.sportsAioBase, ctx);
    if (disc.fightingCatalogId) {
      const path = disc.fightingHasUfcGenre
        ? `/catalog/movie/${encodeURIComponent(disc.fightingCatalogId)}/genre=UFC.json`
        : `/catalog/movie/${encodeURIComponent(disc.fightingCatalogId)}.json`;
      mfUfc = await fetchJsonSafe<CatalogPayload>(
        buildUpstreamUrl(cfg.sportsAioBase, path),
        "mf:ufc",
        cfg.cacheTtlSeconds,
        ctx,
      );
    }
  }

  const srMma = cfg.sportsReplayBase
    ? await fetchJsonSafe<CatalogPayload>(
        buildUpstreamUrl(cfg.sportsReplayBase, "/catalog/movie/mma.json"),
        "sr:mma",
        cfg.cacheTtlSeconds,
        ctx,
      )
    : null;

  const combined = [...(srMma?.metas ?? []), ...(mfUfc?.metas ?? [])];
  const seen = new Set<string>();
  const out: { meta: StremioMeta; priority: number; sortTs: number; eventNumber: number }[] = [];

  for (const m of combined) {
    if (!m.name) continue;
    if (cfg.excludeWrestling && isWrestling(m.name)) continue;
    if (!isUfcOrMma(m.name)) continue;

    const p = parseCombatEvent(m.name, "ufc", m.releaseInfo);
    const dedupKey = p.cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const { poster, background } = buildUfcArt(cfg, p);
    out.push({
      priority: p.priority,
      sortTs: parseSortableIsoTs(p.isoDate),
      eventNumber: p.eventNumber ?? 0,
      meta: {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster",
        releaseInfo: p.date || undefined,
        description: p.description,
        genres: ["UFC", "MMA"],
      },
    });
  }

  // Deterministic chronological sort: English first, then highest UFC/FN number or latest real ISO date
  out.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.eventNumber !== a.eventNumber) return b.eventNumber - a.eventNumber;
    if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
    return a.meta.name.localeCompare(b.meta.name);
  });
  return out.map((x) => x.meta);
}

export async function getBoxingCatalog(cfg: RuntimeConfig, ctx: ExecutionContext): Promise<StremioMeta[]> {
  let mfAll: CatalogPayload | null = null;
  if (cfg.sportsAioBase) {
    const disc = await discoverUpstreamCatalogs(cfg.sportsAioBase, ctx);
    if (disc.fightingCatalogId) {
      mfAll = await fetchJsonSafe<CatalogPayload>(
        buildUpstreamUrl(cfg.sportsAioBase, `/catalog/movie/${encodeURIComponent(disc.fightingCatalogId)}.json`),
        "mf:fighting_all",
        cfg.cacheTtlSeconds,
        ctx,
      );
    }
  }

  const srBox = cfg.sportsReplayBase
    ? await fetchJsonSafe<CatalogPayload>(
        buildUpstreamUrl(cfg.sportsReplayBase, "/catalog/movie/boxing.json"),
        "sr:boxing",
        cfg.cacheTtlSeconds,
        ctx,
      )
    : null;

  const combined = [
    ...(srBox?.metas ?? []),
    ...(mfAll?.metas ?? []).filter((m) => isBoxing(m.name) && (!cfg.excludeWrestling || !isWrestling(m.name))),
  ];
  const seen = new Set<string>();
  const out: { meta: StremioMeta; priority: number; sortTs: number }[] = [];

  for (const m of combined) {
    if (!m.name) continue;
    if (cfg.excludeWrestling && isWrestling(m.name)) continue;
    const p = parseCombatEvent(m.name, "boxing", m.releaseInfo);
    const dedupKey = p.cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
      theme: "boxing",
      badge: "BOXING",
      topLine: p.home ?? p.cleanTitle,
      bottomLine: p.away,
      monogram1: clubMonogram(p.home ?? p.cleanTitle),
      monogram2: p.away ? clubMonogram(p.away) : undefined,
      pill: p.away ? undefined : "FULL FIGHT",
      date: p.date || undefined,
      footer: "OPENSPORTS · FULL FIGHT",
    });

    out.push({
      priority: p.priority,
      sortTs: parseSortableIsoTs(p.isoDate),
      meta: {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster",
        releaseInfo: p.date || undefined,
        description: p.description,
        genres: ["Boxing"],
      },
    });
  }

  out.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
    return a.meta.name.localeCompare(b.meta.name);
  });
  return out.map((x) => x.meta);
}

export async function getMotorsportArchivesCatalog(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  genre?: string,
): Promise<StremioMeta[]> {
  if (!cfg.sportsAioBase) return [];
  const disc = await discoverUpstreamCatalogs(cfg.sportsAioBase, ctx);
  if (!disc.formulioSeriesCatalogId) return [];

  const raw = await fetchJsonSafe<CatalogPayload>(
    buildUpstreamUrl(
      cfg.sportsAioBase,
      `/catalog/series/${encodeURIComponent(disc.formulioSeriesCatalogId)}.json`,
    ),
    "form:series",
    cfg.cacheTtlSeconds,
    ctx,
  );
  const metas = raw?.metas ?? [];
  const g = (genre ?? "").trim().toLowerCase();
  return metas
    .filter((m) => {
      if (!g || g === "all") return true;
      if (g.includes("moto")) return /motogp/i.test(m.name);
      return !/motogp/i.test(m.name);
    })
    .map((m) => {
      const isMoto = /motogp/i.test(m.name);
      const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
        theme: isMoto ? "motogp" : "f1",
        badge: isMoto ? "MOTOGP ARCHIVE" : "FORMULA 1 ARCHIVE",
        topLine: m.name,
        pill: "ALL SESSIONS",
        leagueLogoCode: isMoto ? undefined : "lg/f1",
        monogram1: isMoto ? "MGP" : undefined,
        footer: "FULL SEASON ARCHIVE",
      });
      return {
        ...m,
        poster,
        background,
        posterShape: "poster" as const,
        description: `${m.name} — Full season archive (Practice, Qualifying, Sprint & Race).`,
      };
    });
}

export async function getMotorsportLatestCatalog(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  genre?: string,
): Promise<StremioMeta[]> {
  if (!cfg.sportsAioBase) return [];
  // Dynamically discover the primary F1 and MotoGP series IDs from the user's Formulio catalog
  const archives = await getMotorsportArchivesCatalog(cfg, ctx);
  const primaryF1 =
    archives.find((m) => /sky.*uhd|sky.*f1/i.test(m.name)) ??
    archives.find((m) => !/motogp/i.test(m.name));
  const primaryMoto = archives.find((m) => /motogp/i.test(m.name));

  const targets = [primaryF1, primaryMoto].filter(
    (x): x is StremioMeta => Boolean(x && SAFE_SERIES_ID_RE.test(x.id)),
  );
  if (targets.length === 0) return [];

  const seriesPayloads = await Promise.all(
    targets.map((t) =>
      fetchJsonSafe<MetaPayload>(
        buildUpstreamUrl(cfg.sportsAioBase!, `/meta/series/${encodeURIComponent(t.id)}.json`),
        `form:${t.id}`,
        cfg.cacheTtlSeconds,
        ctx,
      ).then((payload) => ({ series: t, videos: payload?.meta?.videos ?? [] })),
    ),
  );

  const items: {
    meta: StremioMeta;
    sortWeek: number;
    sessionPriority: number;
    sortTs: number;
    sport: "f1" | "motogp";
  }[] = [];

  for (const { series, videos } of seriesPayloads) {
    for (const v of videos) {
      if (!v.id || !v.title) continue;
      const parsed = parseMotorsportSession(series.name, v.title, v.released, v.season);
      if (!parsed.keep) continue;

      // Preserve the exact upstream video ID losslessly via base64url (no :1:1 collisions!)
      const syntheticId = `os:f1:${series.id}:${encodeB64Url(v.id)}`;
      const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
        theme: parsed.sport,
        badge: parsed.sport === "motogp" ? (parsed.isUhd ? "MOTOGP 4K" : "MOTOGP") : parsed.isUhd ? "FORMULA 1 · 4K" : "FORMULA 1",
        topLine: parsed.gpName,
        pill: parsed.session,
        date: parsed.date || undefined,
        leagueLogoCode: parsed.sport === "f1" ? "lg/f1" : undefined,
        monogram1: parsed.sport === "motogp" ? "MGP" : undefined,
        footer: "OPENSPORTS · FULL REPLAY",
      });

      const ts = v.released ? Date.parse(v.released) || 0 : 0;
      // Deterministic transitive grouping key: ISO week bucket (4-day race weekend) -> session priority -> timestamp
      const sortWeek = Math.floor(ts / (4 * 86400_000));
      items.push({
        sortWeek,
        sessionPriority: parsed.sessionPriority,
        sortTs: ts,
        sport: parsed.sport,
        meta: {
          id: syntheticId,
          type: "movie",
          name: parsed.cleanTitle,
          poster,
          background,
          posterShape: "poster",
          releaseInfo: parsed.date || undefined,
          description: `${parsed.cleanTitle}${parsed.date ? ` · ${parsed.date}` : ""} — Session Replay.`,
          genres: [parsed.sport === "motogp" ? "MotoGP" : "Formula 1"],
        },
      });
    }
  }

  items.sort((a, b) => {
    if (b.sortWeek !== a.sortWeek) return b.sortWeek - a.sortWeek;
    if (b.sessionPriority !== a.sessionPriority) return b.sessionPriority - a.sessionPriority;
    return b.sortTs - a.sortTs;
  });

  const g = (genre ?? "").trim().toLowerCase();
  const filtered =
    !g || g === "all"
      ? items
      : g.includes("moto")
        ? items.filter((x) => x.sport === "motogp")
        : items.filter((x) => x.sport === "f1");

  return filtered.slice(0, 40).map((x) => x.meta);
}

export async function getSportReplayGenericCatalog(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  srCatalogId: "basketball" | "football" | "hockey" | "tennis" | "other",
): Promise<StremioMeta[]> {
  if (!cfg.sportsReplayBase) return [];
  const domainMap: Partial<Record<typeof srCatalogId, SportDomain>> = {
    basketball: "nba",
    football: "nfl",
    hockey: "nhl",
  };
  const domain = domainMap[srCatalogId];

  const [raw, teamIdx] = await Promise.all([
    fetchJsonSafe<CatalogPayload>(
      buildUpstreamUrl(cfg.sportsReplayBase, `/catalog/movie/${srCatalogId}.json`),
      `sr:${srCatalogId}`,
      cfg.cacheTtlSeconds,
      ctx,
    ),
    domain ? getTeamIndex(domain, ctx) : Promise.resolve({} as TeamIndex),
  ]);
  const metas = raw?.metas ?? [];

  return metas.map((m) => {
    if (srCatalogId === "basketball") {
      const p = parseBasketballMatch(m.name, m.releaseInfo);
      const { poster, background } = buildMatchArt(cfg, teamIdx, {
        theme: "nba",
        league: p.league,
        topLine: p.home ?? p.cleanTitle,
        bottomLine: p.away,
        date: p.date || undefined,
        footer: "OPENSPORTS · FULL GAME",
      });
      return {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster",
        releaseInfo: p.date || undefined,
        description: p.description,
        genres: [p.league, "Basketball"],
      };
    }
    if (srCatalogId === "football") {
      const p = parseGridironMatch(m.name, m.releaseInfo);
      const { poster, background } = buildMatchArt(cfg, teamIdx, {
        theme: "nfl",
        league: p.league,
        topLine: p.home ?? p.cleanTitle,
        bottomLine: p.away,
        date: p.date || undefined,
        footer: "OPENSPORTS · FULL GAME",
      });
      return {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster",
        releaseInfo: p.date || undefined,
        description: p.description,
        genres: [p.league, "American Football"],
      };
    }
    if (srCatalogId === "hockey") {
      const p = parseHockeyMatch(m.name, m.releaseInfo);
      const { poster, background } = buildMatchArt(cfg, teamIdx, {
        theme: "nhl",
        league: "NHL",
        topLine: p.home ?? p.cleanTitle,
        bottomLine: p.away,
        date: p.date || undefined,
        footer: "OPENSPORTS · FULL GAME",
      });
      return {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster",
        releaseInfo: p.date || undefined,
        description: p.description,
        genres: ["NHL", "Hockey"],
      };
    }
    const clean = cleanRawNoise(m.name);
    const { home, away } = splitMatchup(clean, false);
    const isoDate = m.releaseInfo?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
    const date = formatShortDate(isoDate);
    const theme: PosterTheme = srCatalogId === "tennis" ? "tennis" : "other";
    const badge = srCatalogId === "tennis" ? "TENNIS" : "SPORTS REPLAY";
    const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
      theme,
      badge,
      topLine: home ?? clean,
      bottomLine: away,
      monogram1: clubMonogram(home ?? clean),
      monogram2: away ? clubMonogram(away) : undefined,
      date: date || undefined,
      footer: "OPENSPORTS · FULL REPLAY",
    });
    return {
      id: m.id,
      type: "movie",
      name: home && away ? `${home} vs ${away}` : clean || m.name,
      poster,
      background,
      posterShape: "poster",
      releaseInfo: date || undefined,
      description: `${badge}${date ? ` · ${date}` : ""} — Full Replay.`,
      genres: [badge],
    };
  });
}

/**
 * Searches ONLY enabled & configured catalogs so cold requests stay well below
 * Cloudflare Workers Free Tier's 50-subrequest ceiling.
 */
export async function searchSportsVODs(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  query: string,
  targetType: "movie" | "series",
): Promise<StremioMeta[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const terms = q.split(/\s+/).filter(Boolean);

  const matchesAll = (m: StremioMeta): boolean => {
    const hay = `${m.name} ${m.description ?? ""} ${(m.genres ?? []).join(" ")} ${m.releaseInfo ?? ""}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  };

  if (targetType === "series") {
    const tasks: Array<Promise<StremioMeta[]>> = [];
    if (cfg.sportsReplayBase && cfg.enabledCatalogs.has("clubs")) tasks.push(getFootballClubsCatalog(cfg, ctx));
    if (cfg.sportsAioBase && cfg.enabledCatalogs.has("motorsport")) tasks.push(getMotorsportArchivesCatalog(cfg, ctx));
    return (await Promise.all(tasks)).flat().filter(matchesAll).slice(0, 30);
  }

  const tasks: Array<Promise<StremioMeta[]>> = [];
  if (cfg.sportsReplayBase && cfg.enabledCatalogs.has("football")) tasks.push(getFootballCatalog(cfg, ctx));
  if ((cfg.sportsReplayBase || cfg.sportsAioBase) && cfg.enabledCatalogs.has("ufc")) tasks.push(getUfcCatalog(cfg, ctx));
  if ((cfg.sportsReplayBase || cfg.sportsAioBase) && cfg.enabledCatalogs.has("boxing")) tasks.push(getBoxingCatalog(cfg, ctx));
  if (cfg.sportsAioBase && cfg.enabledCatalogs.has("motorsport")) tasks.push(getMotorsportLatestCatalog(cfg, ctx));
  if (cfg.sportsReplayBase && cfg.enabledCatalogs.has("nba")) tasks.push(getSportReplayGenericCatalog(cfg, ctx, "basketball"));
  if (cfg.sportsReplayBase && cfg.enabledCatalogs.has("nfl")) tasks.push(getSportReplayGenericCatalog(cfg, ctx, "football"));
  if (cfg.sportsReplayBase && cfg.enabledCatalogs.has("nhl")) tasks.push(getSportReplayGenericCatalog(cfg, ctx, "hockey"));
  if (cfg.sportsReplayBase && cfg.enabledCatalogs.has("tennis")) tasks.push(getSportReplayGenericCatalog(cfg, ctx, "tennis"));

  return (await Promise.all(tasks)).flat().filter(matchesAll).slice(0, 40);
}

export async function resolveMeta(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  type: string,
  id: string,
): Promise<StremioMeta | null> {
  if (id.startsWith("espn:")) {
    return resolveEspnEventMeta(cfg.origin, ctx, id);
  }

  if (id.startsWith("os:f1:") && cfg.sportsAioBase) {
    const parts = id.split(":");
    if (parts.length !== 4) return null;
    const seriesId = parts[2];
    const videoId = decodeB64Url(parts[3]);
    if (!SAFE_SERIES_ID_RE.test(seriesId) || !videoId) return null;

    const seriesMeta = await fetchJsonSafe<MetaPayload>(
      buildUpstreamUrl(cfg.sportsAioBase, `/meta/series/${encodeURIComponent(seriesId)}.json`),
      `form:${seriesId}`,
      cfg.cacheTtlSeconds,
      ctx,
    );
    const vid = (seriesMeta?.meta?.videos ?? []).find((v) => v.id === videoId);
    const seriesName = seriesMeta?.meta?.name ?? "Motorsport";
    const parsed = parseMotorsportSession(seriesName, vid?.title ?? seriesName, vid?.released, vid?.season);
    const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
      theme: parsed.sport,
      badge: parsed.sport === "motogp" ? (parsed.isUhd ? "MOTOGP 4K" : "MOTOGP") : parsed.isUhd ? "FORMULA 1 · 4K" : "FORMULA 1",
      topLine: parsed.gpName || seriesName,
      pill: parsed.session || "REPLAY",
      date: parsed.date || undefined,
      leagueLogoCode: parsed.sport === "f1" ? "lg/f1" : undefined,
      monogram1: parsed.sport === "motogp" ? "MGP" : undefined,
      footer: "OPENSPORTS · FULL REPLAY",
    });
    return {
      id,
      type: "movie",
      name: parsed.cleanTitle || vid?.title || seriesName,
      poster,
      background,
      posterShape: "poster",
      releaseInfo: parsed.date || undefined,
      description: `${parsed.cleanTitle || vid?.title || seriesName} — Session Replay.`,
      genres: [parsed.sport === "motogp" ? "MotoGP" : "Formula 1"],
    };
  }

  if ((id.startsWith("sports-replay:") || id.startsWith("team.")) && cfg.sportsReplayBase) {
    const raw = await fetchJsonSafe<MetaPayload>(
      buildUpstreamUrl(cfg.sportsReplayBase, `/meta/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`),
      `sr:meta:${type}:${id}`,
      cfg.cacheTtlSeconds,
      ctx,
    );
    const m = raw?.meta;
    if (!m) return null;

    if (id.startsWith("team.")) {
      const soccerIdx = await getTeamIndex("soccer", ctx);
      const vis = lookupTeamVisual(soccerIdx, m.name);
      const cleanedVideos = (m.videos ?? []).map((v) => {
        const p = parseFootballMatch(v.title, v.released);
        return {
          ...v,
          title: `${p.cleanTitle}${p.league !== "FOOTBALL" ? ` (${p.league})` : ""}`,
        };
      });
      const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
        theme: "club",
        badge: "CLUB REPLAYS",
        topLine: m.name,
        monogram1: clubMonogram(m.name),
        crest1Code: vis?.logoCode,
        color1: vis?.color,
        pill: "RECENT MATCHES",
        footer: "OPENSPORTS · CLUB REPLAYS",
      });
      return {
        ...m,
        poster,
        background,
        posterShape: "poster",
        description: `${m.name} — Recent full-match replays.`,
        videos: cleanedVideos,
      };
    }

    const hay = `${m.genres?.join(" ") ?? ""} ${m.name}`;
    const isBball = /\b(nba|euroleague|ncaa\s+basketball|basketball)\b/i.test(hay);
    const isHockey = /\b(nhl|hockey)\b/i.test(hay);
    const isGridiron = /\b(nfl|american\s+football|super\s+bowl)\b/i.test(hay);
    const isBox = isBoxing(m.name);
    const isUfc = isUfcOrMma(m.name);

    const parsed = isBox
      ? parseCombatEvent(m.name, "boxing", m.releaseInfo)
      : isUfc
        ? parseCombatEvent(m.name, "ufc", m.releaseInfo)
        : isBball
          ? parseBasketballMatch(m.name, m.releaseInfo)
          : isHockey
            ? parseHockeyMatch(m.name, m.releaseInfo)
            : isGridiron
              ? parseGridironMatch(m.name, m.releaseInfo)
              : parseFootballMatch(m.name, m.releaseInfo);

    const domain: SportDomain | null = isBball ? "nba" : isHockey ? "nhl" : isGridiron ? "nfl" : isBox || isUfc ? null : "soccer";
    const teamIdx = domain ? await getTeamIndex(domain, ctx) : ({} as TeamIndex);
    const { poster, background } = isUfc
      ? buildUfcArt(cfg, parsed)
      : buildMatchArt(cfg, teamIdx, {
          theme: parsed.theme,
          league: parsed.league,
          topLine: parsed.home ?? parsed.cleanTitle,
          bottomLine: parsed.away,
          date: parsed.date || undefined,
          footer: "OPENSPORTS · FULL REPLAY",
        });

    return {
      ...m,
      name: parsed.cleanTitle,
      poster,
      background,
      posterShape: "poster",
      releaseInfo: parsed.date || undefined,
      description: parsed.description,
    };
  }

  if (cfg.sportsAioBase && (id.startsWith("mf") || id.startsWith("hpy"))) {
    const raw = await fetchJsonSafe<MetaPayload>(
      buildUpstreamUrl(cfg.sportsAioBase, `/meta/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`),
      `aio:meta:${type}:${id}`,
      cfg.cacheTtlSeconds,
      ctx,
    );
    const m = raw?.meta;
    if (!m) return null;

    if (id.startsWith("hpy")) {
      const isMoto = /motogp/i.test(m.name);
      const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
        theme: isMoto ? "motogp" : "f1",
        badge: isMoto ? "MOTOGP ARCHIVE" : "FORMULA 1 ARCHIVE",
        topLine: m.name,
        pill: "ALL SESSIONS",
        leagueLogoCode: isMoto ? undefined : "lg/f1",
        monogram1: isMoto ? "MGP" : undefined,
        footer: "FULL SEASON ARCHIVE",
      });
      const sortedVideos = [...(m.videos ?? [])].sort((a, b) => {
        if ((b.season ?? 0) !== (a.season ?? 0)) return (b.season ?? 0) - (a.season ?? 0);
        return (b.episode ?? 0) - (a.episode ?? 0);
      });
      return { ...m, poster, background, videos: sortedVideos };
    }

    const sport: "ufc" | "boxing" = isBoxing(m.name) ? "boxing" : "ufc";
    const parsed = parseCombatEvent(m.name, sport, m.releaseInfo);
    const { poster, background } =
      sport === "ufc"
        ? buildUfcArt(cfg, parsed)
        : buildPosterAndBannerUrls(cfg.origin, {
            theme: "boxing",
            badge: parsed.league,
            topLine: parsed.home ?? parsed.cleanTitle,
            bottomLine: parsed.away,
            monogram1: clubMonogram(parsed.home ?? parsed.cleanTitle),
            monogram2: parsed.away ? clubMonogram(parsed.away) : undefined,
            pill: parsed.away ? undefined : "FULL FIGHT",
            date: parsed.date || undefined,
            footer: "OPENSPORTS · FULL FIGHT",
          });
    return {
      ...m,
      name: parsed.cleanTitle,
      poster,
      background,
      posterShape: "poster",
      releaseInfo: parsed.date || undefined,
      description: parsed.description,
    };
  }

  return null;
}

/**
 * Filters streams when `httpOnly` is enabled:
 * Rejects P2P `infoHash` entries, `magnet:` links, and `.torrent` file downloads.
 * Preserves the upstream stream's provider label instead of stamping a synthetic "Debrid" label.
 */
export function filterStreams(
  streams: StremioStream[],
  httpOnly: boolean,
  fallbackLabel?: string,
): StremioStream[] {
  return streams
    .filter((s) => {
      if (!httpOnly) return Boolean(s.url || s.infoHash);
      if (s.infoHash) return false;
      if (!s.url || !/^https?:\/\//i.test(s.url)) return false;
      if (/\.torrent(?:\?|$|#)/i.test(s.url)) return false;
      return true;
    })
    .map((s) => {
      const cleanedTitle = cleanRawNoise(s.title ?? s.description ?? "");
      return {
        ...s,
        name: s.name || fallbackLabel || "HTTP Stream",
        title: cleanedTitle || s.title,
      };
    });
}

/**
 * Resolves streams from configured replay adapters with `ttl = 0` (never caches personalized stream URLs).
 */
export async function resolveStreams(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  type: string,
  id: string,
): Promise<StremioStream[]> {
  if (id.startsWith("os:f1:") && cfg.sportsAioBase) {
    const parts = id.split(":");
    if (parts.length !== 4) return [];
    const seriesId = parts[2];
    const videoId = decodeB64Url(parts[3]);
    if (!SAFE_SERIES_ID_RE.test(seriesId) || !videoId) return [];
    const primary = await fetchJsonSafe<StreamPayload>(
      buildUpstreamUrl(cfg.sportsAioBase, `/stream/series/${encodeURIComponent(videoId)}.json`),
      "stream:f1",
      0,
      ctx,
    );
    return filterStreams(primary?.streams ?? [], cfg.httpOnly);
  }

  if ((id.startsWith("sports-replay:") || id.startsWith("team.")) && cfg.sportsReplayBase) {
    const raw = await fetchJsonSafe<StreamPayload>(
      buildUpstreamUrl(cfg.sportsReplayBase, `/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`),
      "stream:sr",
      0,
      ctx,
    );
    return filterStreams(raw?.streams ?? [], cfg.httpOnly);
  }

  if (cfg.sportsAioBase && (id.startsWith("mf") || id.startsWith("hpy"))) {
    const raw = await fetchJsonSafe<StreamPayload>(
      buildUpstreamUrl(cfg.sportsAioBase, `/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`),
      "stream:aio",
      0,
      ctx,
    );
    return filterStreams(raw?.streams ?? [], cfg.httpOnly);
  }

  return [];
}
