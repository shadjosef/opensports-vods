// Stateless configuration codec, strict SSRF URL sanitizer, and manifest-aware Nuvio Collection export.
import type { StremioManifest } from "./types";

export type CatalogToggleKey =
  | "espn_events"
  | "football"
  | "clubs"
  | "ufc"
  | "boxing"
  | "motorsport"
  | "nba"
  | "nfl"
  | "nhl"
  | "tennis";

export const ALL_CATALOG_TOGGLES: CatalogToggleKey[] = [
  "espn_events",
  "football",
  "clubs",
  "ufc",
  "boxing",
  "motorsport",
  "nba",
  "nfl",
  "nhl",
  "tennis",
];

export interface UserAddonConfig {
  /** Optional Sports Replay manifest base URL (experimental replay adapter). */
  sportsReplayBase?: string;
  /** Optional MediaFusion Sports / Formulio / AIOStreams sports manifest base URL (experimental). */
  sportsAioBase?: string;
  /** Strip raw P2P infoHash, magnet, and .torrent URLs so only direct HTTP streams pass through. */
  httpOnly: boolean;
  /** Hide WWE / AEW / pro-wrestling from UFC & Boxing catalogs. */
  excludeWrestling: boolean;
  /** Enabled catalog groups. */
  catalogs: CatalogToggleKey[];
  /** Optional custom addon display name. */
  name?: string;
}

const MAX_CONFIG_B64_LEN = 2048;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Strictly validates an upstream manifest URL:
 * - HTTPS only, default port 443 only (rejects arbitrary ports)
 * - Blocks localhost, IPv4/IPv6 literals, `.local`, `.internal`, embedded credentials
 * - Strips `/manifest.json` from pathname while preserving optional query parameters
 */
export function sanitizeUpstreamBaseUrl(
  raw?: string,
  allowedHostsCsv?: string,
): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== "https:") return undefined;
  if (parsed.username || parsed.password) return undefined;
  if (parsed.port && parsed.port !== "443") return undefined;

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".nip.io") ||
    host.endsWith(".sslip.io") ||
    host.endsWith(".xip.io") ||
    host.includes(":") ||
    IPV4_RE.test(host)
  ) {
    return undefined;
  }

  if (allowedHostsCsv && allowedHostsCsv.trim()) {
    const allowed = allowedHostsCsv
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length > 0 && !allowed.some((a) => host === a || host.endsWith(`.${a}`))) {
      return undefined;
    }
  }

  const cleanPath = parsed.pathname.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}${parsed.search}`;
}

export function encodeUserConfig(cfg: UserAddonConfig): string {
  const compact: Record<string, unknown> = {
    d: cfg.httpOnly ? 1 : 0,
    w: cfg.excludeWrestling ? 1 : 0,
    c: cfg.catalogs,
  };
  if (cfg.sportsReplayBase) compact.sr = cfg.sportsReplayBase;
  if (cfg.sportsAioBase) compact.sa = cfg.sportsAioBase;
  if (cfg.name && cfg.name.trim()) compact.n = cfg.name.trim().slice(0, 32);

  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Decodes a Base64URL config payload.
 * Explicitly returns `null` if any supplied upstream URL fails validation (never silently strips).
 */
export function decodeUserConfig(
  encoded: string,
  allowedHostsCsv?: string,
): UserAddonConfig | null {
  if (!encoded || encoded.length > MAX_CONFIG_B64_LEN) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;

  try {
    const pad = encoded.length % 4 === 0 ? "" : "=".repeat(4 - (encoded.length % 4));
    const bin = atob(encoded.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;

    let sportsReplayBase: string | undefined;
    if (typeof raw.sr === "string" && raw.sr.trim()) {
      sportsReplayBase = sanitizeUpstreamBaseUrl(raw.sr, allowedHostsCsv);
      if (!sportsReplayBase) return null;
    }

    let sportsAioBase: string | undefined;
    if (typeof raw.sa === "string" && raw.sa.trim()) {
      sportsAioBase = sanitizeUpstreamBaseUrl(raw.sa, allowedHostsCsv);
      if (!sportsAioBase) return null;
    }

    const validSet = new Set<string>(ALL_CATALOG_TOGGLES);
    let catalogs: CatalogToggleKey[];
    if (Array.isArray(raw.c)) {
      catalogs = raw.c.filter((x): x is CatalogToggleKey => typeof x === "string" && validSet.has(x));
    } else {
      catalogs =
        sportsReplayBase || sportsAioBase
          ? ["football", "clubs", "ufc", "boxing", "motorsport", "nba", "nfl", "nhl", "tennis"]
          : ["espn_events"];
    }

    return {
      sportsReplayBase,
      sportsAioBase,
      httpOnly: raw.d !== 0,
      excludeWrestling: raw.w !== 0,
      catalogs,
      name: typeof raw.n === "string" ? raw.n.trim().slice(0, 32) : undefined,
    };
  } catch {
    return null;
  }
}

export function defaultMetadataOnlyConfig(): UserAddonConfig {
  return {
    httpOnly: true,
    excludeWrestling: true,
    catalogs: ["espn_events"],
  };
}

/**
 * Generates a manifest-aware Nuvio Collections JSON (`nuvio.tv/account/collections -> Import`)
 * where EVERY exported folder references a catalog that actually exists in `manifest`.
 */
export function buildNuvioCollectionExport(origin: string, manifest: StremioManifest) {
  const hub = (k: string) => `${origin}/api/v1/hub.png?k=${k}&v=10`;
  const addonId = manifest.id;
  const catalogIds = new Set(manifest.catalogs.map((c) => `${c.type}:${c.id}`));

  const makeFolder = (
    id: string,
    title: string,
    coverEmoji: string,
    hubKey: string,
    sources: Array<{ type: string; catalogId: string; genre?: string }>,
  ) => {
    const validSources = sources.filter((s) => catalogIds.has(`${s.type}:${s.catalogId}`));
    if (validSources.length === 0) return null;
    return {
      id,
      title,
      coverEmoji,
      coverImageUrl: hub(hubKey),
      heroBackdropUrl: hub(hubKey),
      tileShape: "LANDSCAPE",
      hideTitle: true,
      sources: validSources.map((s) => ({
        provider: "addon",
        addonId,
        ...s,
      })),
    };
  };

  const hasReplayCatalogs = manifest.catalogs.some((c) => c.id !== "os.espn.events" && !c.id.includes("search"));

  const folders = hasReplayCatalogs
    ? [
        makeFolder("os-pl", "Premier League", "⚽", "premier_league", [
          { type: "movie", catalogId: "os.football.top", genre: "Premier League" },
        ]),
        makeFolder("os-football", "All Football", "🌍", "all_football", [
          { type: "movie", catalogId: "os.football.top" },
        ]),
        makeFolder("os-clubs", "Football Clubs", "🏟️", "football_clubs", [
          { type: "series", catalogId: "os.football.clubs" },
        ]),
        makeFolder("os-ufc", "UFC & MMA", "🥊", "ufc", [{ type: "movie", catalogId: "os.ufc" }]),
        makeFolder("os-boxing", "Boxing", "🥋", "boxing", [{ type: "movie", catalogId: "os.boxing" }]),
        makeFolder("os-f1", "Formula 1", "🏎️", "f1", [
          { type: "movie", catalogId: "os.f1.latest", genre: "Formula 1" },
          { type: "series", catalogId: "os.f1.archives", genre: "Formula 1" },
        ]),
        makeFolder("os-motogp", "MotoGP", "🏍️", "motogp", [
          { type: "movie", catalogId: "os.f1.latest", genre: "MotoGP" },
          { type: "series", catalogId: "os.f1.archives", genre: "MotoGP" },
        ]),
        makeFolder("os-nba", "NBA & Basketball", "🏀", "nba", [{ type: "movie", catalogId: "os.nba" }]),
        makeFolder("os-nfl", "NFL & Football", "🏈", "nfl", [{ type: "movie", catalogId: "os.nfl" }]),
        makeFolder("os-nhl", "NHL Hockey", "🏒", "nhl", [{ type: "movie", catalogId: "os.nhl" }]),
        makeFolder("os-tennis", "Tennis & More", "🎾", "tennis", [{ type: "movie", catalogId: "os.tennis" }]),
      ]
    : [
        makeFolder("espn-pl", "Premier League", "⚽", "premier_league", [
          { type: "movie", catalogId: "os.espn.events", genre: "Premier League" },
        ]),
        makeFolder("espn-ucl", "Champions League", "🌍", "all_football", [
          { type: "movie", catalogId: "os.espn.events", genre: "Champions League" },
        ]),
        makeFolder("espn-ufc", "UFC", "🥊", "ufc", [
          { type: "movie", catalogId: "os.espn.events", genre: "UFC" },
        ]),
        makeFolder("espn-f1", "Formula 1", "🏎️", "f1", [
          { type: "movie", catalogId: "os.espn.events", genre: "Formula 1" },
        ]),
        makeFolder("espn-nba", "NBA", "🏀", "nba", [
          { type: "movie", catalogId: "os.espn.events", genre: "NBA" },
        ]),
        makeFolder("espn-nfl", "NFL", "🏈", "nfl", [
          { type: "movie", catalogId: "os.espn.events", genre: "NFL" },
        ]),
        makeFolder("espn-nhl", "NHL", "🏒", "nhl", [
          { type: "movie", catalogId: "os.espn.events", genre: "NHL" },
        ]),
      ];

  return [
    {
      id: hasReplayCatalogs ? "opensports-replays-hub" : "opensports-fixtures-hub",
      title: hasReplayCatalogs ? "Sports VODs" : "Sports Fixtures",
      viewMode: "TABBED_GRID",
      pinToTop: false,
      showAllTab: true,
      focusGlowEnabled: true,
      backdropImageUrl: hub("sports_hero"),
      folders: folders.filter((f): f is NonNullable<typeof f> => f !== null),
    },
  ];
}
