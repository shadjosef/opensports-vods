import type { CatalogToggleKey } from "./config";
import {
  getEspnUfcCalendar,
  getLeagueLogoCode,
  getTeamIndex,
  lookupEspnUfcEvent,
  lookupEuroleagueClubVisual,
  lookupTeamVisual,
  resolveEspnEventMeta,
  resolveOfficialUfcArtwork,
  type EspnUfcEvent,
  type OfficialUfcArtwork,
  type SportDomain,
  type SubrequestBudget,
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
  params.set("v", "10");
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

const jsonMemCache = new Map<string, { data: unknown; exp: number }>();

/**
 * Fetches JSON from an upstream manifest with strict redirect blocking, response size caps,
 * and optional short-lived in-isolate + edge caching (never used for personalized stream payloads).
 */
async function fetchJsonSafe<T>(
  url: string,
  cacheTag: string,
  ttlSeconds: number,
  ctx: ExecutionContext,
): Promise<T | null> {
  const cache = caches.default;
  let cacheReq: Request | null = null;
  let memKey: string | null = null;
  const now = Date.now();

  if (ttlSeconds > 0) {
    const scopedHash = await hashShort(url);
    memKey = `${cacheTag}:${scopedHash}`;
    const memHit = jsonMemCache.get(memKey);
    if (memHit && memHit.exp > now) {
      return memHit.data as T;
    }
    cacheReq = new Request(
      `https://cache.opensports.internal/v2/${encodeURIComponent(cacheTag)}/${scopedHash}`,
    );
    const cached = await cache.match(cacheReq);
    if (cached) {
      try {
        const parsed = (await cached.json()) as T;
        if (jsonMemCache.size > 140) jsonMemCache.clear();
        jsonMemCache.set(memKey, { data: parsed, exp: now + ttlSeconds * 1000 });
        return parsed;
      } catch {
        // fall through
      }
    }
  }

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "OpenSports/0.2" },
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const cl = Number(res.headers.get("content-length") || "0");
    if (cl > MAX_JSON_BYTES) return null;
    const text = await res.text();
    if (text.length > MAX_JSON_BYTES) return null;

    const data = JSON.parse(text) as T;
    if (ttlSeconds > 0 && cacheReq && memKey) {
      if (jsonMemCache.size > 140) jsonMemCache.clear();
      jsonMemCache.set(memKey, { data, exp: now + ttlSeconds * 1000 });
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

const SAFE_UFC_SUB_ID_RE =
  /^(?:mf[a-zA-Z0-9_-]{1,32}|tt\d{5,12}|sports-replay:[a-zA-Z0-9_-]{4,64})$/;
const MAX_MERGED_UFC_IDS = 4;

export function parseMergedUfcIds(id: string): string[] {
  if (!id.startsWith("os:ufc:")) return [];
  return id
    .slice("os:ufc:".length)
    .split("~")
    .filter((sub) => SAFE_UFC_SUB_ID_RE.test(sub))
    .slice(0, MAX_MERGED_UFC_IDS);
}

function buildUfcArt(
  cfg: RuntimeConfig,
  p: { cleanTitle: string; league: string; date: string; cardSegment?: string; isFrenchOnly?: boolean },
): { poster: string; background: string } {
  const basePill = p.cardSegment ?? "FULL EVENT";
  const pill = p.isFrenchOnly ? `${basePill} · FR` : basePill;
  const cleaned = p.cleanTitle
    .replace(/\s*\(\s*(early\s+prelims|prelims|main\s+card|fr)\s*\)\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  let badge = p.league;
  let topLine = cleaned.replace(/[’‘]/g, "'") || p.cleanTitle;
  const ppvSplit = topLine.match(/^(UFC\s+(?:Freedom\s+)?\d{2,4})\b[^:]*:\s*(.+)$/i);
  const fnSplit = !ppvSplit
    ? topLine.match(/^(UFC\s+Fight\s+Night|Noche\s+UFC)(?:\s+\d{2,4})?\s*[:\-]\s*(.+)$/i)
    : null;
  const ufcSplit = ppvSplit ?? fnSplit;
  if (ufcSplit && ufcSplit[2].trim().length >= 5) {
    badge = ufcSplit[1].toUpperCase();
    topLine = ufcSplit[2].trim();
  }

  return buildPosterAndBannerUrls(cfg.origin, {
    theme: "ufc",
    badge,
    topLine,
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

interface RawUfcCandidate {
  id: string;
  rawName: string;
  parsed: ReturnType<typeof parseCombatEvent>;
  espn: EspnUfcEvent | null;
}

export function mergeAndEnrichUfcCandidates(
  rawMetas: StremioMeta[],
  calendar: EspnUfcEvent[],
  excludeWrestling = true,
): Array<{
  mergedId: string;
  title: string;
  league: string;
  isoDate?: string;
  date: string;
  cardSegment?: "MAIN + PRELIMS" | "EARLY PRELIMS" | "PRELIMS" | "MAIN CARD";
  isFrenchOnly: boolean;
  eventNumber: number;
  sortTs: number;
  description: string;
}> {
  const candidates: RawUfcCandidate[] = [];
  for (const m of rawMetas) {
    if (!m.id || !m.name) continue;
    if (excludeWrestling && isWrestling(m.name)) continue;
    if (!isUfcOrMma(m.name) && !m.id.startsWith("sports-replay:")) continue;
    if (!SAFE_UFC_SUB_ID_RE.test(m.id)) continue;
    const parsed = parseCombatEvent(m.name, "ufc", m.releaseInfo);
    const espn = lookupEspnUfcEvent(calendar, m.name, parsed.isoDate);
    candidates.push({ id: m.id, rawName: m.name, parsed, espn });
  }

  // Propagate ESPN matches across entries sharing the same Fight Night number
  const fnToEspn = new Map<number, EspnUfcEvent>();
  for (const c of candidates) {
    if (c.parsed.fightNightNumber !== undefined && c.espn && !fnToEspn.has(c.parsed.fightNightNumber)) {
      fnToEspn.set(c.parsed.fightNightNumber, c.espn);
    }
  }

  // Exact bijective bracket interpolation for bare Fight Night numbers
  const espnFightNights = calendar.filter((e) => e.isFightNight);
  const anchoredFn: Array<{ fnNum: number; calIdx: number }> = [];
  for (const [fnNum, ev] of fnToEspn.entries()) {
    const idx = espnFightNights.findIndex((e) => e.isoDate === ev.isoDate && e.label === ev.label);
    if (idx !== -1) anchoredFn.push({ fnNum, calIdx: idx });
  }
  anchoredFn.sort((a, b) => a.fnNum - b.fnNum);
  for (let i = 0; i + 1 < anchoredFn.length; i++) {
    const low = anchoredFn[i];
    const high = anchoredFn[i + 1];
    const numSpan = high.fnNum - low.fnNum;
    const idxSpan = high.calIdx - low.calIdx;
    if (numSpan > 1 && numSpan === idxSpan) {
      for (let offset = 1; offset < numSpan; offset++) {
        const fnNum = low.fnNum + offset;
        const target = espnFightNights[low.calIdx + offset];
        if (target && !fnToEspn.has(fnNum)) {
          fnToEspn.set(fnNum, target);
        }
      }
    }
  }

  for (const c of candidates) {
    if (!c.espn && c.parsed.fightNightNumber !== undefined) {
      c.espn = fnToEspn.get(c.parsed.fightNightNumber) ?? null;
    }
  }

  const groups = new Map<string, RawUfcCandidate[]>();
  for (const c of candidates) {
    let key: string;
    if (c.espn) {
      key = `espn:${c.espn.isoDate}:${c.espn.label.toLowerCase()}`;
    } else if (c.parsed.ppvNumber !== undefined) {
      key = `ppv:${c.parsed.ppvNumber}`;
    } else if (c.parsed.fightNightNumber !== undefined) {
      key = `fn:${c.parsed.fightNightNumber}`;
    } else {
      key = `raw:${c.parsed.cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    }
    const bucket = groups.get(key);
    if (bucket) bucket.push(c);
    else groups.set(key, [c]);
  }

  const out: Array<{
    mergedId: string;
    title: string;
    league: string;
    isoDate?: string;
    date: string;
    cardSegment?: "MAIN + PRELIMS" | "EARLY PRELIMS" | "PRELIMS" | "MAIN CARD";
    isFrenchOnly: boolean;
    eventNumber: number;
    sortTs: number;
    description: string;
  }> = [];

  for (const bucket of groups.values()) {
    const ranked = [...bucket].sort((a, b) => {
      const score = (x: RawUfcCandidate): number => {
        let s = 0;
        if (!x.parsed.isFrench && !x.parsed.isRussian) s += 100;
        if (x.parsed.cardSegment !== "PRELIMS" && x.parsed.cardSegment !== "EARLY PRELIMS") s += 40;
        if (x.parsed.cardSegment === "MAIN + PRELIMS") s += 10;
        if (x.id.startsWith("tt")) s += 12;
        else if (x.id.startsWith("mf")) s += 8;
        if (x.parsed.home && x.parsed.away) s += 5;
        return s;
      };
      return score(b) - score(a);
    });

    const uniqueIds: string[] = [];
    for (const r of ranked) {
      if (!uniqueIds.includes(r.id)) uniqueIds.push(r.id);
      if (uniqueIds.length >= MAX_MERGED_UFC_IDS) break;
    }

    const espn = ranked.find((r) => r.espn)?.espn ?? null;
    const best = ranked[0];
    const hasMainOrFull = ranked.some(
      (r) => r.parsed.cardSegment !== "PRELIMS" && r.parsed.cardSegment !== "EARLY PRELIMS",
    );
    const isFrenchOnly = ranked.every((r) => r.parsed.isFrench);
    const isRussianOnly = ranked.every((r) => r.parsed.isRussian);
    const cardSegment = hasMainOrFull ? undefined : best.parsed.cardSegment;

    const isoDate = espn?.isoDate ?? ranked.find((r) => r.parsed.isoDate)?.parsed.isoDate;
    const date = formatShortDate(isoDate);
    const baseTitle = espn?.label ?? best.parsed.cleanTitle.replace(/\s*\((?:Prelims|Early Prelims|FR|RU)\)/gi, "").trim();
    const titleSuffix = [
      cardSegment === "PRELIMS" ? "(Prelims)" : cardSegment === "EARLY PRELIMS" ? "(Early Prelims)" : null,
      isFrenchOnly ? "(FR)" : isRussianOnly ? "(RU)" : null,
    ]
      .filter(Boolean)
      .join(" ");
    const title = titleSuffix ? `${baseTitle} ${titleSuffix}` : baseTitle;
    const league = espn ? "UFC" : best.parsed.league;
    const mergedId = `os:ufc:${uniqueIds.join("~")}`;

    out.push({
      mergedId,
      title,
      league,
      isoDate,
      date,
      cardSegment,
      isFrenchOnly,
      eventNumber: Math.max(...ranked.map((r) => r.parsed.eventNumber ?? 0)),
      sortTs: parseSortableIsoTs(isoDate),
      description: `${league}${date ? ` · ${date}` : ""} — Full Event Replay.`,
    });
  }

  out.sort((a, b) => {
    if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
    if (b.eventNumber !== a.eventNumber) return b.eventNumber - a.eventNumber;
    return a.title.localeCompare(b.title);
  });
  return out;
}

export async function getUfcCatalog(
  cfg: RuntimeConfig,
  ctx: ExecutionContext,
  opts?: { maxUncachedArtSubrequests?: number },
): Promise<StremioMeta[]> {
  const mfPromise = (async (): Promise<StremioMeta[]> => {
    if (!cfg.sportsAioBase) return [];
    const disc = await discoverUpstreamCatalogs(cfg.sportsAioBase, ctx);
    if (!disc.fightingCatalogId) return [];
    const cid = encodeURIComponent(disc.fightingCatalogId);
    // Fetch BOTH unfiltered fighting pages (skip=0,100,200 where newer untagged UFC events live)
    // AND genre=UFC when advertised, in parallel!
    const paths: Array<{ path: string; tag: string }> = [
      { path: `/catalog/movie/${cid}.json`, tag: "mf:fighting_0" },
      { path: `/catalog/movie/${cid}/skip=100.json`, tag: "mf:fighting_100" },
      { path: `/catalog/movie/${cid}/skip=200.json`, tag: "mf:fighting_200" },
    ];
    if (disc.fightingHasUfcGenre) {
      paths.push({ path: `/catalog/movie/${cid}/genre=UFC.json`, tag: "mf:ufc" });
    }
    const pages = await Promise.all(
      paths.map((p) =>
        fetchJsonSafe<CatalogPayload>(
          buildUpstreamUrl(cfg.sportsAioBase!, p.path),
          p.tag,
          cfg.cacheTtlSeconds,
          ctx,
        ),
      ),
    );
    return pages.flatMap((p) => p?.metas ?? []);
  })();

  const [mfMetas, srMma, ufcCalendar] = await Promise.all([
    mfPromise,
    cfg.sportsReplayBase
      ? fetchJsonSafe<CatalogPayload>(
          buildUpstreamUrl(cfg.sportsReplayBase, "/catalog/movie/mma.json"),
          "sr:mma",
          cfg.cacheTtlSeconds,
          ctx,
        )
      : Promise.resolve(null),
    getEspnUfcCalendar(ctx),
  ]);

  const combined = [...(srMma?.metas ?? []), ...mfMetas];
  const merged = mergeAndEnrichUfcCandidates(combined, ufcCalendar, cfg.excludeWrestling);

  // Resolve official UFC posters & 16:9 backdrops via Cinemeta (edge + isolate cached 7 days)
  // and prepend newly discovered IMDb tt* IDs so PPV cards unlock multi-scraper English streams!
  const artBudget: SubrequestBudget = { remaining: opts?.maxUncachedArtSubrequests ?? 26 };
  const officialArts: OfficialUfcArtwork[] = await Promise.all(
    merged.map((ev) => {
      const subIds = parseMergedUfcIds(ev.mergedId);
      const existingTt = subIds.find((s) => s.startsWith("tt"));
      return resolveOfficialUfcArtwork(ev.title, existingTt, ctx, artBudget);
    }),
  );

  return merged.map((ev, idx) => {
    const official = officialArts[idx];
    const subIds = parseMergedUfcIds(ev.mergedId);
    let finalId = ev.mergedId;
    let finalTitle = ev.title;
    let isFrenchOnly = ev.isFrenchOnly;

    if (official?.imdbId && !subIds.includes(official.imdbId)) {
      const enrichedIds = [official.imdbId, ...subIds].slice(0, MAX_MERGED_UFC_IDS);
      finalId = `os:ufc:${enrichedIds.join("~")}`;
      if (isFrenchOnly && /\bUFC\s+\d{2,4}\b/i.test(finalTitle)) {
        isFrenchOnly = false;
        finalTitle = finalTitle.replace(/\s*\(FR\)\s*$/i, "").trim();
      }
    }

    const fallbackArt = buildUfcArt(cfg, {
      cleanTitle: finalTitle,
      league: ev.league,
      date: ev.date,
      cardSegment: ev.cardSegment,
      isFrenchOnly,
    });
    return {
      id: finalId,
      type: "movie",
      name: finalTitle,
      poster: official?.poster ?? fallbackArt.poster,
      background: official?.background ?? fallbackArt.background,
      posterShape: "poster",
      releaseInfo: ev.date || undefined,
      description: ev.description,
      genres: ["UFC", "MMA"],
    };
  });
}

export async function getBoxingCatalog(cfg: RuntimeConfig, ctx: ExecutionContext): Promise<StremioMeta[]> {
  const mfPromise = (async (): Promise<StremioMeta[]> => {
    if (!cfg.sportsAioBase) return [];
    const disc = await discoverUpstreamCatalogs(cfg.sportsAioBase, ctx);
    if (!disc.fightingCatalogId) return [];
    const cid = encodeURIComponent(disc.fightingCatalogId);
    const [p0, p100] = await Promise.all([
      fetchJsonSafe<CatalogPayload>(
        buildUpstreamUrl(cfg.sportsAioBase, `/catalog/movie/${cid}.json`),
        "mf:fighting_0",
        cfg.cacheTtlSeconds,
        ctx,
      ),
      fetchJsonSafe<CatalogPayload>(
        buildUpstreamUrl(cfg.sportsAioBase, `/catalog/movie/${cid}/skip=100.json`),
        "mf:fighting_100",
        cfg.cacheTtlSeconds,
        ctx,
      ),
    ]);
    return [...(p0?.metas ?? []), ...(p100?.metas ?? [])];
  })();

  const [mfAllMetas, srBox] = await Promise.all([
    mfPromise,
    cfg.sportsReplayBase
      ? fetchJsonSafe<CatalogPayload>(
          buildUpstreamUrl(cfg.sportsReplayBase, "/catalog/movie/boxing.json"),
          "sr:boxing",
          cfg.cacheTtlSeconds,
          ctx,
        )
      : Promise.resolve(null),
  ]);

  const combined = [
    ...(srBox?.metas ?? []),
    ...mfAllMetas.filter((m) => isBoxing(m.name) && (!cfg.excludeWrestling || !isWrestling(m.name))),
  ];
  const seen = new Set<string>();
  const out: { meta: StremioMeta; priority: number; sortTs: number }[] = [];

  for (const m of combined) {
    if (!m.name || !isBoxing(m.name)) continue;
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
    if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
    if (b.priority !== a.priority) return b.priority - a.priority;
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

  const [raw, teamIdx, soccerIdx] = await Promise.all([
    fetchJsonSafe<CatalogPayload>(
      buildUpstreamUrl(cfg.sportsReplayBase, `/catalog/movie/${srCatalogId}.json`),
      `sr:${srCatalogId}`,
      cfg.cacheTtlSeconds,
      ctx,
    ),
    domain ? getTeamIndex(domain, ctx) : Promise.resolve({} as TeamIndex),
    srCatalogId === "basketball" ? getTeamIndex("soccer", ctx) : Promise.resolve({} as TeamIndex),
  ]);
  const metas = raw?.metas ?? [];

  return metas.map((m) => {
    if (srCatalogId === "basketball") {
      const p = parseBasketballMatch(m.name, m.releaseInfo);
      const topLine = p.home ?? p.cleanTitle;
      const bottomLine = p.away;
      const isEuro = p.league === "EUROLEAGUE";
      const t1 = isEuro
        ? lookupEuroleagueClubVisual(soccerIdx, topLine)
        : lookupTeamVisual(teamIdx, topLine);
      const t2 = bottomLine
        ? isEuro
          ? lookupEuroleagueClubVisual(soccerIdx, bottomLine)
          : lookupTeamVisual(teamIdx, bottomLine)
        : null;
      const hasNbaCrest = (t1?.logoCode.startsWith("nba/") ?? false) || (t2?.logoCode.startsWith("nba/") ?? false);
      const hasNcaaCrest = (t1?.logoCode.startsWith("ncaa/") ?? false) || (t2?.logoCode.startsWith("ncaa/") ?? false);
      const resolvedLeague = hasNbaCrest
        ? "NBA"
        : p.league === "NBA" && hasNcaaCrest
          ? "NCAA BASKETBALL"
          : p.league;
      const { poster, background } = buildPosterAndBannerUrls(cfg.origin, {
        theme: "nba",
        badge: resolvedLeague,
        topLine,
        bottomLine,
        date: p.date || undefined,
        footer: "OPENSPORTS · FULL GAME",
        monogram1: clubMonogram(topLine),
        monogram2: bottomLine ? clubMonogram(bottomLine) : undefined,
        crest1Code: t1?.logoCode,
        crest2Code: t2?.logoCode,
        color1: t1?.color,
        color2: t2?.color,
        leagueLogoCode: getLeagueLogoCode(resolvedLeague),
      });
      return {
        id: m.id,
        type: "movie",
        name: p.cleanTitle,
        poster,
        background,
        posterShape: "poster",
        releaseInfo: p.date || undefined,
        description: `${resolvedLeague}${p.date ? ` · ${p.date}` : ""} — Full Game Replay.`,
        genres: [resolvedLeague, "Basketball"],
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
  if ((cfg.sportsReplayBase || cfg.sportsAioBase) && cfg.enabledCatalogs.has("ufc")) {
    tasks.push(getUfcCatalog(cfg, ctx, { maxUncachedArtSubrequests: 0 }));
  }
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

  if (id.startsWith("os:ufc:")) {
    const subIds = parseMergedUfcIds(id);
    if (subIds.length === 0) return null;
    const catalog = await getUfcCatalog(cfg, ctx, { maxUncachedArtSubrequests: 6 });
    const exact =
      catalog.find((item) => item.id === id) ??
      catalog.find((item) => parseMergedUfcIds(item.id).some((s) => subIds.includes(s)));
    if (exact) return { ...exact, id };

    const primaryId = subIds[0];
    const base = primaryId.startsWith("sports-replay:") ? cfg.sportsReplayBase : cfg.sportsAioBase;
    if (!base) return null;
    const [raw, cal] = await Promise.all([
      fetchJsonSafe<MetaPayload>(
        buildUpstreamUrl(base, `/meta/movie/${encodeURIComponent(primaryId)}.json`),
        `ufc:meta:${primaryId}`,
        cfg.cacheTtlSeconds,
        ctx,
      ),
      getEspnUfcCalendar(ctx),
    ]);
    const m = raw?.meta;
    if (!m) return null;
    const espn = lookupEspnUfcEvent(cal, m.name);
    const parsed = parseCombatEvent(m.name, "ufc", m.releaseInfo);
    const date = formatShortDate(espn?.isoDate ?? parsed.isoDate);
    const cleanTitle = espn?.label ?? parsed.cleanTitle;
    const league = espn ? "UFC" : parsed.league;
    const official = await resolveOfficialUfcArtwork(
      cleanTitle,
      subIds.find((s) => s.startsWith("tt")),
      ctx,
    );
    const fallbackArt = buildUfcArt(cfg, {
      cleanTitle,
      league,
      date,
      cardSegment: parsed.cardSegment,
      isFrenchOnly: parsed.isFrench,
    });
    return {
      ...m,
      id,
      type: "movie",
      name: cleanTitle,
      poster: official.poster ?? fallbackArt.poster,
      background: official.background ?? fallbackArt.background,
      posterShape: "poster",
      releaseInfo: date || undefined,
      description: `${league}${date ? ` · ${date}` : ""} — Full Event Replay.`,
      genres: ["UFC", "MMA"],
    };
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
    const [teamIdx, soccerIdx] = await Promise.all([
      domain ? getTeamIndex(domain, ctx) : Promise.resolve({} as TeamIndex),
      isBball && parsed.league === "EUROLEAGUE" ? getTeamIndex("soccer", ctx) : Promise.resolve({} as TeamIndex),
    ]);

    let resolvedLeague = parsed.league;
    let poster: string;
    let background: string;
    if (isUfc) {
      ({ poster, background } = buildUfcArt(cfg, parsed));
    } else if (isBball && parsed.league === "EUROLEAGUE") {
      const topLine = parsed.home ?? parsed.cleanTitle;
      const bottomLine = parsed.away;
      const t1 = lookupEuroleagueClubVisual(soccerIdx, topLine);
      const t2 = bottomLine ? lookupEuroleagueClubVisual(soccerIdx, bottomLine) : null;
      ({ poster, background } = buildPosterAndBannerUrls(cfg.origin, {
        theme: parsed.theme,
        badge: parsed.league,
        topLine,
        bottomLine,
        date: parsed.date || undefined,
        footer: "OPENSPORTS · FULL GAME",
        monogram1: clubMonogram(topLine),
        monogram2: bottomLine ? clubMonogram(bottomLine) : undefined,
        crest1Code: t1?.logoCode,
        crest2Code: t2?.logoCode,
        color1: t1?.color,
        color2: t2?.color,
        leagueLogoCode: getLeagueLogoCode(parsed.league),
      }));
    } else {
      const topLine = parsed.home ?? parsed.cleanTitle;
      const bottomLine = parsed.away;
      if (isBball && resolvedLeague !== "EUROLEAGUE") {
        const t1 = lookupTeamVisual(teamIdx, topLine);
        const t2 = bottomLine ? lookupTeamVisual(teamIdx, bottomLine) : null;
        const hasNbaCrest = (t1?.logoCode.startsWith("nba/") ?? false) || (t2?.logoCode.startsWith("nba/") ?? false);
        const hasNcaaCrest = (t1?.logoCode.startsWith("ncaa/") ?? false) || (t2?.logoCode.startsWith("ncaa/") ?? false);
        if (hasNbaCrest) resolvedLeague = "NBA";
        else if (resolvedLeague === "NBA" && hasNcaaCrest) resolvedLeague = "NCAA BASKETBALL";
      }
      ({ poster, background } = buildMatchArt(cfg, teamIdx, {
        theme: parsed.theme,
        league: resolvedLeague,
        topLine,
        bottomLine,
        date: parsed.date || undefined,
        footer: "OPENSPORTS · FULL REPLAY",
      }));
    }

    return {
      ...m,
      name: parsed.cleanTitle,
      poster,
      background,
      posterShape: "poster",
      releaseInfo: parsed.date || undefined,
      description: `${resolvedLeague}${parsed.date ? ` · ${parsed.date}` : ""} — Full Replay.`,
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
      const rawName = s.name || fallbackLabel || "HTTP Stream";
      // Remove decorative magnet emojis from verified HTTPS-only streams so users never confuse them with P2P
      const cleanName = httpOnly
        ? rawName.replace(/\s*🧲\s*/g, " ").replace(/\s{2,}/g, " ").trim() || "HTTP Stream"
        : rawName;
      return {
        ...s,
        name: cleanName,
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
  if (id.startsWith("os:ufc:")) {
    const subIds = parseMergedUfcIds(id);
    if (subIds.length === 0) return [];
    const batches = await Promise.all(
      subIds.map(async (subId) => {
        const base = subId.startsWith("sports-replay:") ? cfg.sportsReplayBase : cfg.sportsAioBase;
        if (!base) return [];
        const raw = await fetchJsonSafe<StreamPayload>(
          buildUpstreamUrl(base, `/stream/movie/${encodeURIComponent(subId)}.json`),
          "stream:ufc",
          0,
          ctx,
        );
        return filterStreams(raw?.streams ?? [], cfg.httpOnly);
      }),
    );

    const seenKeys = new Set<string>();
    const combined: Array<{ stream: StremioStream; rank: number; order: number }> = [];
    let order = 0;
    for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
      for (const s of batches[batchIdx]) {
        const dedupKey = s.url ?? s.infoHash;
        if (!dedupKey || seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        const filename = String((s.behaviorHints as Record<string, unknown> | undefined)?.filename ?? "");
        const rawText = `${s.name ?? ""} ${s.title ?? ""} ${s.description ?? ""} ${filename}`;
        const hay = rawText.toLowerCase();
        let rank = 100 - batchIdx * 2;
        const isCached = /⚡/.test(rawText);
        const isUncached = /⏳/.test(rawText);
        const is4k = /\b(2160p|4k|uhd)\b/.test(hay);
        const is1080 = /\b1080p\b/.test(hay);
        const is720 = /\b720p\b/.test(hay);
        const hasEnglish = /\b(english|eng)\b|🇬🇧|🇺🇸/.test(hay);
        const isForeign =
          (/\b(french|truefrench|vff|vfq|vostfr|czech|russian|rus|ru|rutor|spanish|german|polish)\b|🇷🇺|🇫🇷|🇪🇸|🇩🇪|🇵🇱|🇨🇿/.test(
            hay,
          ) ||
            /[\u0400-\u04ff]/.test(rawText)) &&
          !hasEnglish;
        const isPressOrClip = /\b(press\s*conf|weigh[\s-]?in|embedded|countdown|конференция)\b/i.test(rawText);
        const isPrelimsOnly = /\bprelims\b/.test(hay) && !/\bmain\b/.test(hay);
        if (isCached) rank += 35;
        else if (isUncached) rank -= 15;
        if (hasEnglish) rank += 15;
        if (is4k) rank += 12;
        else if (is1080) rank += 8;
        else if (is720) rank += 3;
        if (isForeign) rank -= 80;
        if (isPressOrClip) rank -= 45;
        if (isPrelimsOnly) rank -= 25;
        combined.push({ stream: s, rank, order: order++ });
      }
    }
    combined.sort((a, b) => (b.rank !== a.rank ? b.rank - a.rank : a.order - b.order));
    return combined.map((x) => x.stream);
  }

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
