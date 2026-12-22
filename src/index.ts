import { timingSafeEqual } from "node:crypto";
import {
  fetchDecodedEspnPng,
  loadBackdropPlate,
  renderHeroBannerPng,
  renderHubCoverPng,
  renderPosterPng,
  themeToPlateKey,
  type PosterPngInput,
} from "./artwork";
import {
  buildNuvioCollectionExport,
  decodeUserConfig,
  defaultMetadataOnlyConfig,
  sanitizeUpstreamBaseUrl,
  type UserAddonConfig,
} from "./config";
import { renderConfigureHtml } from "./configure";
import {
  ESPN_METADATA_FEEDS,
  getEspnMetadataCatalog,
  getLeagueLogoCode,
  getTeamIndex,
  inferDomainAndThemeFromLeague,
  lookupTeamVisual,
  resolveSafeEspnImageUrl,
} from "./espn";
import { clubMonogram } from "./parser";
import type { PosterTheme, StremioCatalog, StremioManifest } from "./types";
import {
  getBoxingCatalog,
  getFootballCatalog,
  getFootballClubsCatalog,
  getMotorsportArchivesCatalog,
  getMotorsportLatestCatalog,
  getSportReplayGenericCatalog,
  getUfcCatalog,
  resolveMeta,
  resolveStreams,
  searchSportsVODs,
  type RuntimeConfig,
} from "./upstream";

export const VERSION = "0.2.0";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(body: unknown, status = 200, cacheControl = "public, max-age=300"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? cacheControl : "no-store",
    },
  });
}

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export async function verifyTokenConstantTime(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
}

export function buildManifest(
  addonName: string,
  origin: string,
  cfg: UserAddonConfig,
): StremioManifest {
  const displayName = cfg.name || addonName;
  const hasSr = Boolean(cfg.sportsReplayBase);
  const hasSa = Boolean(cfg.sportsAioBase);
  const enabled = new Set(cfg.catalogs);
  const catalogs: StremioCatalog[] = [];

  if (enabled.has("espn_events") || (!hasSr && !hasSa)) {
    catalogs.push({
      type: "movie",
      id: "os.espn.events",
      name: "🏟️ Sports Fixtures (ESPN)",
      extra: [
        {
          name: "genre",
          isRequired: false,
          options: ["All", ...ESPN_METADATA_FEEDS.map((f) => f.genre)],
        },
      ],
    });
  }

  if (hasSr && enabled.has("football")) {
    catalogs.push({
      type: "movie",
      id: "os.football.top",
      name: "⚽ Football Replays",
      extra: [
        {
          name: "genre",
          isRequired: false,
          options: [
            "All",
            "Premier League",
            "Champions League",
            "La Liga",
            "Serie A",
            "Bundesliga",
            "Ligue 1",
            "Cups",
          ],
        },
      ],
    });
  }
  if ((hasSr || hasSa) && enabled.has("ufc")) {
    catalogs.push({ type: "movie", id: "os.ufc", name: "🥊 UFC & MMA Replays" });
  }
  if (hasSa && enabled.has("motorsport")) {
    catalogs.push({
      type: "movie",
      id: "os.f1.latest",
      name: "🏎️ F1 & MotoGP Sessions",
      extra: [{ name: "genre", isRequired: false, options: ["All", "Formula 1", "MotoGP"] }],
    });
  }
  if (hasSr && enabled.has("nba")) {
    catalogs.push({ type: "movie", id: "os.nba", name: "🏀 NBA & Basketball" });
  }
  if (hasSr && enabled.has("clubs")) {
    catalogs.push({ type: "series", id: "os.football.clubs", name: "🏟️ Football Clubs" });
  }
  if ((hasSr || hasSa) && enabled.has("boxing")) {
    catalogs.push({ type: "movie", id: "os.boxing", name: "🥋 Boxing Replays" });
  }
  if (hasSr && enabled.has("nfl")) {
    catalogs.push({ type: "movie", id: "os.nfl", name: "🏈 NFL & Football" });
  }
  if (hasSr && enabled.has("nhl")) {
    catalogs.push({ type: "movie", id: "os.nhl", name: "🏒 NHL Hockey" });
  }
  if (hasSr && enabled.has("tennis")) {
    catalogs.push({ type: "movie", id: "os.tennis", name: "🎾 Tennis & Other Sports" });
  }
  if (hasSa && enabled.has("motorsport")) {
    catalogs.push({
      type: "series",
      id: "os.f1.archives",
      name: "🏁 F1 & MotoGP Archives",
      extra: [{ name: "genre", isRequired: true, options: ["All", "Formula 1", "MotoGP"] }],
    });
  }

  if (hasSr || hasSa) {
    catalogs.push(
      { type: "movie", id: "os.search", name: "Sports VOD Search", extra: [{ name: "search", isRequired: true }] },
      { type: "series", id: "os.search.clubs", name: "Sports Clubs Search", extra: [{ name: "search", isRequired: true }] },
    );
  }

  // Strictly scope advertised ID prefixes to ONLY what this configuration actually resolves
  const metaPrefixes: string[] = [];
  const streamPrefixes: string[] = [];
  if (enabled.has("espn_events") || (!hasSr && !hasSa)) {
    metaPrefixes.push("espn:");
  }
  if (hasSr) {
    metaPrefixes.push("sports-replay:", "team.");
    streamPrefixes.push("sports-replay:", "team.");
  }
  if (hasSr || hasSa) {
    metaPrefixes.push("os:ufc:");
    streamPrefixes.push("os:ufc:");
  }
  if (hasSa) {
    metaPrefixes.push("os:f1:", "mf", "hpy");
    streamPrefixes.push("os:f1:", "mf", "hpy");
  }

  const catalogTypes = Array.from(new Set(catalogs.map((c) => c.type)));
  const resources: StremioManifest["resources"] = [
    { name: "catalog", types: catalogTypes.length > 0 ? catalogTypes : ["movie"] },
    { name: "meta", types: catalogTypes.length > 0 ? catalogTypes : ["movie"], idPrefixes: metaPrefixes },
  ];
  if (streamPrefixes.length > 0) {
    resources.push({ name: "stream", types: catalogTypes, idPrefixes: streamPrefixes });
  }

  // Distinct addon ID between metadata-only and configured replay modes prevents Stremio/Nuvio overwrites
  const addonId = hasSr || hasSa ? "org.opensports.replays" : "org.opensports.fixtures";

  return {
    id: addonId,
    version: VERSION,
    name: displayName,
    description:
      hasSr || hasSa
        ? "Self-hosted sports replay catalogs with generated PNG match posters, 16:9 hero banners, and configurable upstream adapters."
        : "Self-hosted sports fixture metadata catalog (ESPN public feeds) with generated PNG match posters and 16:9 hero banners. Metadata only — serves no streams.",
    logo: `${origin}/api/v1/hub.png?k=sports_hero&v=10`,
    types: catalogTypes.length > 0 ? catalogTypes : ["movie"],
    idPrefixes: metaPrefixes,
    resources,
    catalogs,
    behaviorHints: { configurable: true, configurationRequired: false },
  };
}

function parseExtraPath(extraSegment?: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  if (!extraSegment) return out;
  const cleaned = extraSegment.replace(/\.json$/i, "");
  for (const part of cleaned.split("&")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      const k = safeDecode(part.slice(0, eq));
      const v = safeDecode(part.slice(eq + 1));
      if (k === null || v === null) return null;
      out[k] = v;
    }
  }
  return out;
}

const VALID_THEMES = new Set<PosterTheme>([
  "pl",
  "ucl",
  "laliga",
  "seriea",
  "bundesliga",
  "ligue1",
  "cup",
  "football",
  "club",
  "ufc",
  "boxing",
  "f1",
  "motogp",
  "nba",
  "nfl",
  "nhl",
  "tennis",
  "other",
]);

interface HubPreset {
  theme: PosterTheme;
  badge: string;
  title: string;
  subtitle: string;
  logoCode?: string;
}

export const HUB_PRESETS: Record<string, HubPreset> = {
  sports_hero: { theme: "ucl", badge: "OPENSPORTS · HUB", title: "SPORTS HUB", subtitle: "FOOTBALL · UFC · F1 · NBA · NFL · NHL", logoCode: undefined },
  premier_league: { theme: "pl", badge: "ENGLAND · TOP FLIGHT", title: "PREMIER LEAGUE", subtitle: "MATCHDAY FIXTURES & REPLAYS", logoCode: "ld/23" },
  all_football: { theme: "ucl", badge: "EUROPE & WORLD", title: "ALL FOOTBALL", subtitle: "UCL · LA LIGA · SERIE A · BUNDESLIGA · CUPS", logoCode: "ld/2" },
  football_clubs: { theme: "club", badge: "CLUB DIRECTORY", title: "FOOTBALL CLUBS", subtitle: "BROWSE MATCHES BY CLUB", logoCode: "ld/23" },
  ufc: { theme: "ufc", badge: "UFC & MMA", title: "UFC & MMA", subtitle: "MAIN CARDS & FIGHT NIGHTS", logoCode: "lg/ufc" },
  boxing: { theme: "boxing", badge: "BOXING", title: "BOXING", subtitle: "FIGHT NIGHT CARDS", logoCode: undefined },
  f1: { theme: "f1", badge: "MOTORSPORT", title: "FORMULA 1", subtitle: "RACES, QUALIFYING & SPRINTS", logoCode: "lg/f1" },
  motogp: { theme: "motogp", badge: "MOTORSPORT", title: "MOTOGP", subtitle: "RACES, SPRINTS & QUALIFYING", logoCode: undefined },
  nba: { theme: "nba", badge: "BASKETBALL", title: "BASKETBALL", subtitle: "NBA, EUROLEAGUE & NCAA", logoCode: "lg/nba" },
  nfl: { theme: "nfl", badge: "AMERICAN FOOTBALL", title: "NFL FOOTBALL", subtitle: "NFL & COLLEGE FOOTBALL", logoCode: "lg/nfl" },
  nhl: { theme: "nhl", badge: "ICE HOCKEY", title: "NHL HOCKEY", subtitle: "FULL GAME FIXTURES & REPLAYS", logoCode: "lg/nhl" },
  tennis: { theme: "tennis", badge: "ATP · WTA · MORE", title: "TENNIS & MORE", subtitle: "TOURNAMENTS & MATCH REPLAYS", logoCode: undefined },
};

const ALLOWED_ART_PARAMS: ReadonlyArray<readonly [string, number]> = [
  ["t", 16],
  ["b", 24],
  ["l1", 64],
  ["l2", 64],
  ["d", 20],
  ["date", 20],
  ["p", 20],
  ["pill", 20],
  ["f", 30],
  ["footer", 30],
  ["m1", 3],
  ["m2", 3],
  ["c1", 32],
  ["c2", 32],
  ["h1", 8],
  ["h2", 8],
  ["lg", 32],
  ["home", 64],
  ["away", 64],
  ["event", 64],
  ["league", 32],
  ["sport", 24],
  ["k", 24],
  ["v", 8],
];

/**
 * Builds a canonical cache key URL containing ONLY allowlisted, clamped parameters so
 * arbitrary cache-busting query strings cannot bypass the edge cache or trigger DoS renders.
 */
export function buildCanonicalArtCacheUrl(url: URL): string {
  const clean = new URLSearchParams();
  for (const [key, maxLen] of ALLOWED_ART_PARAMS) {
    const val = url.searchParams.get(key);
    if (val !== null) {
      const trimmed = val.trim().slice(0, maxLen);
      if (trimmed) clean.set(key, trimmed);
    }
  }
  return `https://cache.opensports.internal${url.pathname}?${clean.toString()}`;
}

async function serveEdgeCachedPng(
  url: URL,
  ctx: ExecutionContext,
  renderFn: () => Promise<Uint8Array>,
): Promise<Response> {
  const cache = caches.default;
  const cacheReq = new Request(buildCanonicalArtCacheUrl(url), { method: "GET" });
  const hit = await cache.match(cacheReq);
  if (hit) return hit;

  const png = await renderFn();
  const res = new Response(png as BodyInit, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=604800, immutable",
    },
  });
  ctx.waitUntil(cache.put(cacheReq, res.clone()));
  return res;
}

async function parseUniversalArtInput(
  url: URL,
  assets: Fetcher | undefined,
  ctx: ExecutionContext,
  crestSize: number,
  orientation: "p" | "l",
): Promise<PosterPngInput> {
  const sp = url.searchParams;
  const getClamped = (k: string, max: number): string | undefined => {
    const v = sp.get(k)?.trim();
    return v ? v.slice(0, max) : undefined;
  };

  const homeParam = getClamped("home", 64);
  const awayParam = getClamped("away", 64);
  const eventParam = getClamped("event", 64);
  const leagueParam = getClamped("league", 32);
  const sportParam = getClamped("sport", 24);

  const inferred = inferDomainAndThemeFromLeague(leagueParam, sportParam);

  const rawTheme = (getClamped("t", 16) ?? inferred.theme) as PosterTheme;
  const theme: PosterTheme = VALID_THEMES.has(rawTheme) ? rawTheme : "other";
  const badge = getClamped("b", 24) ?? (leagueParam ? inferred.badge : "SPORTS VOD");
  const topLine = getClamped("l1", 64) ?? homeParam ?? eventParam ?? "Sports Match";
  const bottomLine = getClamped("l2", 64) ?? awayParam;

  let c1Code = getClamped("c1", 32) ?? "";
  let c2Code = getClamped("c2", 32) ?? "";
  let h1 = getClamped("h1", 8);
  let h2 = getClamped("h2", 8);
  const lgCode = getClamped("lg", 32) ?? getLeagueLogoCode(badge) ?? "";

  if ((!c1Code || (bottomLine && !c2Code)) && inferred.domain && (homeParam || awayParam)) {
    const idx = await getTeamIndex(inferred.domain, ctx);
    if (!c1Code && topLine) {
      const v1 = lookupTeamVisual(idx, topLine);
      if (v1) {
        c1Code = v1.logoCode;
        h1 = h1 ?? v1.color;
      }
    }
    if (!c2Code && bottomLine) {
      const v2 = lookupTeamVisual(idx, bottomLine);
      if (v2) {
        c2Code = v2.logoCode;
        h2 = h2 ?? v2.color;
      }
    }
  }

  const u1 = c1Code ? resolveSafeEspnImageUrl(c1Code, crestSize) : null;
  const u2 = c2Code ? resolveSafeEspnImageUrl(c2Code, crestSize) : null;
  const uLg = lgCode ? resolveSafeEspnImageUrl(lgCode, 96) : null;

  const [crest1, crest2, leagueLogo, backdropPlate] = await Promise.all([
    u1 ? fetchDecodedEspnPng(u1, `${c1Code}@${crestSize}`, ctx) : Promise.resolve(null),
    u2 ? fetchDecodedEspnPng(u2, `${c2Code}@${crestSize}`, ctx) : Promise.resolve(null),
    uLg ? fetchDecodedEspnPng(uLg, `${lgCode}@96`, ctx) : Promise.resolve(null),
    loadBackdropPlate(assets, orientation, themeToPlateKey(theme)),
  ]);

  return {
    theme,
    badge,
    topLine,
    bottomLine,
    date: getClamped("d", 20) ?? getClamped("date", 20),
    pill: getClamped("p", 20) ?? getClamped("pill", 20),
    footer: getClamped("f", 30) ?? getClamped("footer", 30) ?? "OPENSPORTS · MATCHDAY",
    monogram1: getClamped("m1", 3) ?? (homeParam ? clubMonogram(homeParam) : undefined),
    monogram2: getClamped("m2", 3) ?? (awayParam ? clubMonogram(awayParam) : undefined),
    clubColor1: h1,
    clubColor2: h2,
    crest1,
    crest2,
    leagueLogo,
    backdropPlate,
  };
}

async function handleAddonRoutes(
  routeSegments: string[],
  origin: string,
  addonName: string,
  cacheTtlSeconds: number,
  userCfg: UserAddonConfig,
  isPersonalized: boolean,
  ctx: ExecutionContext,
): Promise<Response> {
  const route = routeSegments[0] ?? "";
  const readCacheHeader = isPersonalized ? "private, no-store" : "public, max-age=300";

  if (route === "manifest.json") {
    return jsonResponse(buildManifest(addonName, origin, userCfg), 200, readCacheHeader);
  }

  if (route === "nuvio-collection.json") {
    const manifest = buildManifest(addonName, origin, userCfg);
    return jsonResponse(buildNuvioCollectionExport(origin, manifest), 200, readCacheHeader);
  }

  const runtimeCfg: RuntimeConfig = {
    sportsReplayBase: userCfg.sportsReplayBase,
    sportsAioBase: userCfg.sportsAioBase,
    origin,
    httpOnly: userCfg.httpOnly,
    excludeWrestling: userCfg.excludeWrestling,
    enabledCatalogs: new Set(userCfg.catalogs),
    cacheTtlSeconds,
  };

  if (route === "catalog" && routeSegments.length >= 3) {
    const type = safeDecode(routeSegments[1]);
    const rawIdDec = safeDecode(routeSegments[2]);
    if (type === null || rawIdDec === null) {
      return jsonResponse({ error: "Invalid URL encoding" }, 400, "no-store");
    }
    const rawId = rawIdDec.replace(/\.json$/i, "");
    const extra = routeSegments.length >= 4 ? parseExtraPath(routeSegments.slice(3).join("/")) : {};
    if (extra === null) {
      return jsonResponse({ error: "Invalid extra parameter encoding" }, 400, "no-store");
    }

    // Strictly verify catalog type matches advertised manifest type
    const manifest = buildManifest(addonName, origin, userCfg);
    const declared = manifest.catalogs.find((c) => c.id === rawId && c.type === type);
    if (!declared) {
      return jsonResponse({ metas: [] }, 200, readCacheHeader);
    }

    let metas = [];
    switch (rawId) {
      case "os.espn.events":
        metas = await getEspnMetadataCatalog(origin, ctx, extra.genre);
        break;
      case "os.football.top":
        metas = await getFootballCatalog(runtimeCfg, ctx, extra.genre);
        break;
      case "os.football.clubs":
        metas = await getFootballClubsCatalog(runtimeCfg, ctx);
        break;
      case "os.ufc":
        metas = await getUfcCatalog(runtimeCfg, ctx);
        break;
      case "os.boxing":
        metas = await getBoxingCatalog(runtimeCfg, ctx);
        break;
      case "os.f1.latest":
        metas = await getMotorsportLatestCatalog(runtimeCfg, ctx, extra.genre);
        break;
      case "os.f1.archives":
        metas = await getMotorsportArchivesCatalog(runtimeCfg, ctx, extra.genre);
        break;
      case "os.nba":
        metas = await getSportReplayGenericCatalog(runtimeCfg, ctx, "basketball");
        break;
      case "os.nfl":
        metas = await getSportReplayGenericCatalog(runtimeCfg, ctx, "football");
        break;
      case "os.nhl":
        metas = await getSportReplayGenericCatalog(runtimeCfg, ctx, "hockey");
        break;
      case "os.tennis": {
        const [tennis, other] = await Promise.all([
          getSportReplayGenericCatalog(runtimeCfg, ctx, "tennis"),
          getSportReplayGenericCatalog(runtimeCfg, ctx, "other"),
        ]);
        const seen = new Set<string>();
        metas = [...tennis, ...other].filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
        break;
      }
      case "os.search":
        metas = await searchSportsVODs(runtimeCfg, ctx, extra.search ?? "", "movie");
        break;
      case "os.search.clubs":
        metas = await searchSportsVODs(runtimeCfg, ctx, extra.search ?? "", "series");
        break;
      default:
        return jsonResponse({ metas: [] }, 200, readCacheHeader);
    }

    const skip = Math.max(0, Number(extra.skip ?? "0") || 0);
    const page = skip > 0 ? metas.slice(skip, skip + 100) : metas.slice(0, 100);
    return jsonResponse({ metas: page }, 200, readCacheHeader);
  }

  if (route === "meta" && routeSegments.length >= 3) {
    const type = safeDecode(routeSegments[1]);
    const idDec = safeDecode(routeSegments.slice(2).join("/"));
    if (type === null || idDec === null) {
      return jsonResponse({ error: "Invalid URL encoding" }, 400, "no-store");
    }
    const id = idDec.replace(/\.json$/i, "");
    const meta = await resolveMeta(runtimeCfg, ctx, type, id);
    return jsonResponse({ meta }, 200, readCacheHeader);
  }

  if (route === "stream" && routeSegments.length >= 3) {
    const type = safeDecode(routeSegments[1]);
    const idDec = safeDecode(routeSegments.slice(2).join("/"));
    if (type === null || idDec === null) {
      return jsonResponse({ error: "Invalid URL encoding" }, 400, "no-store");
    }
    const id = idDec.replace(/\.json$/i, "");
    const streams = await resolveStreams(runtimeCfg, ctx, type, id);
    // Stream responses may contain user-specific playback URLs — ALWAYS private, no-store
    return jsonResponse({ streams }, 200, "private, no-store");
  }

  return jsonResponse({ error: "Not found" }, 404, "no-store");
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405, "no-store");
    }

    const url = new URL(request.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const origin = url.origin;
    const addonName = env.ADDON_NAME || "OpenSports";
    const cacheTtlSeconds = Number(env.CATALOG_CACHE_TTL_SECONDS || "600");
    // Secure default: multi-tenant mode requires explicit opt-in ("true")
    const allowMultiTenant = String(env.ALLOW_MULTI_TENANT ?? "false").toLowerCase() === "true";

    try {
      // 1. Configure UI
      if (segments.length === 0 || (segments.length === 1 && segments[0] === "configure")) {
        const defaultManifest = buildManifest(addonName, origin, defaultMetadataOnlyConfig());
        return new Response(renderConfigureHtml(origin, addonName, allowMultiTenant, defaultManifest), {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
        });
      }

      // 2. Health check
      if (segments.length === 1 && segments[0] === "health") {
        return jsonResponse(
          {
            ok: true,
            service: "opensports-vods",
            version: VERSION,
            multiTenant: allowMultiTenant,
          },
          200,
          "public, max-age=60",
        );
      }

      // 3. Artwork & Nuvio Collection API (/api/v1/*)
      if (segments[0] === "api" && segments[1] === "v1") {
        const ep = segments[2] ?? "";
        if (ep === "poster.png") {
          return await serveEdgeCachedPng(url, ctx, async () => {
            const input = await parseUniversalArtInput(url, env.ASSETS, ctx, 140, "p");
            return renderPosterPng(input);
          });
        }
        if (ep === "banner.png") {
          return await serveEdgeCachedPng(url, ctx, async () => {
            const input = await parseUniversalArtInput(url, env.ASSETS, ctx, 150, "l");
            return renderHeroBannerPng(input);
          });
        }
        if (ep === "hub.png") {
          return await serveEdgeCachedPng(url, ctx, async () => {
            const key = (url.searchParams.get("k") ?? "sports_hero").slice(0, 24);
            const preset = HUB_PRESETS[key] ?? HUB_PRESETS.sports_hero;
            const logoUrl = preset.logoCode ? resolveSafeEspnImageUrl(preset.logoCode, 176) : null;
            const [logo, backdropPlate] = await Promise.all([
              logoUrl ? fetchDecodedEspnPng(logoUrl, `${preset.logoCode}@176`, ctx) : Promise.resolve(null),
              loadBackdropPlate(env.ASSETS, "l", themeToPlateKey(preset.theme, key)),
            ]);
            return renderHubCoverPng({
              theme: preset.theme,
              badge: preset.badge,
              title: preset.title,
              subtitle: preset.subtitle,
              logo,
              backdropPlate,
            });
          });
        }
        if (ep === "nuvio-collection.json") {
          const defaultManifest = buildManifest(addonName, origin, defaultMetadataOnlyConfig());
          return jsonResponse(buildNuvioCollectionExport(origin, defaultManifest), 200, "public, max-age=600");
        }
        return jsonResponse({ error: "Not found" }, 404, "no-store");
      }

      // 4. Mode 1: Root Fixture Metadata Addon (/manifest.json, /catalog/*, /meta/*)
      if (["manifest.json", "catalog", "meta", "nuvio-collection.json"].includes(segments[0])) {
        return await handleAddonRoutes(
          segments,
          origin,
          addonName,
          cacheTtlSeconds,
          defaultMetadataOnlyConfig(),
          false,
          ctx,
        );
      }

      // 5. Mode 2: Opt-in Stateless Multi-Tenant Replay Adapters (/c/<base64url>/...)
      if (segments[0] === "c" && segments.length >= 3) {
        if (!allowMultiTenant) {
          return jsonResponse({ error: "Multi-tenant mode is disabled on this instance" }, 403, "no-store");
        }
        const decoded = decodeUserConfig(segments[1], env.ALLOWED_UPSTREAM_HOSTS);
        if (!decoded) {
          return jsonResponse({ error: "Invalid configuration token" }, 400, "no-store");
        }
        return await handleAddonRoutes(
          segments.slice(2),
          origin,
          addonName,
          cacheTtlSeconds,
          decoded,
          true,
          ctx,
        );
      }

      // 6. Mode 3: Private Single-Tenant Token Route (/<ACCESS_TOKEN>/...)
      if (env.ACCESS_TOKEN && segments.length >= 2) {
        const ok = await verifyTokenConstantTime(segments[0], env.ACCESS_TOKEN);
        if (ok) {
          const privateCfg: UserAddonConfig = {
            sportsReplayBase: sanitizeUpstreamBaseUrl(env.SPORTS_REPLAY_BASE),
            sportsAioBase: sanitizeUpstreamBaseUrl(env.SPORTS_AIO_BASE),
            httpOnly: true,
            excludeWrestling: true,
            catalogs: ["football", "clubs", "ufc", "boxing", "motorsport", "nba", "nfl", "nhl", "tennis"],
          };
          return await handleAddonRoutes(
            segments.slice(1),
            origin,
            addonName,
            cacheTtlSeconds,
            privateCfg,
            true,
            ctx,
          );
        }
      }

      return jsonResponse({ error: "Not found" }, 404, "no-store");
    } catch {
      return jsonResponse({ error: "Internal server error" }, 500, "no-store");
    }
  },
} satisfies ExportedHandler<Env>;
