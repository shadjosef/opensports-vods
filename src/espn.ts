// OpenSports — Dynamic ESPN Public Roster, Scoreboard & Safe Logo Resolver.
// Note: ESPN's endpoints are unofficial public feeds governed by ESPN / Disney terms;
// this module is intended for self-hosted personal use and degrades cleanly to logo-free monograms.

import { clubMonogram, formatShortDate } from "./parser";
import type { ExperimentalSportsSearchContext, PosterTheme, StremioMeta } from "./types";

export interface TeamVisual {
  logoCode: string; // Safe shorthand code (e.g. "s/363", "nba/lal")
  color?: string; // 6-char hex without '#' (e.g. "034694")
  displayName: string;
}

export type SportDomain = "soccer" | "nba" | "nfl" | "nhl";

interface EspnRosterApi {
  sports?: Array<{
    leagues?: Array<{
      teams?: Array<{
        team?: {
          id?: string;
          displayName?: string;
          shortDisplayName?: string;
          name?: string;
          nickname?: string;
          abbreviation?: string;
          color?: string;
          alternateColor?: string;
          logos?: Array<{ href?: string }>;
        };
      }>;
    }>;
  }>;
}

interface EspnScoreboardCompetitor {
  homeAway?: "home" | "away";
  team?: {
    id?: string;
    displayName?: string;
    shortDisplayName?: string;
    abbreviation?: string;
    color?: string;
    alternateColor?: string;
    logo?: string;
    logos?: Array<{ href?: string }>;
  };
  athlete?: {
    displayName?: string;
    shortName?: string;
  };
}

interface EspnScoreboardEvent {
  id?: string;
  date?: string;
  name?: string;
  shortName?: string;
  status?: { type?: { shortDetail?: string; state?: string; description?: string; completed?: boolean } };
  competitions?: Array<{
    date?: string;
    status?: { type?: { shortDetail?: string; state?: string; description?: string; completed?: boolean } };
    venue?: { fullName?: string; address?: { city?: string; country?: string } };
    broadcasts?: Array<{ names?: string[] }>;
    competitors?: EspnScoreboardCompetitor[];
  }>;
}

interface EspnScoreboardApi {
  events?: EspnScoreboardEvent[];
}

export interface EspnLeagueFeed {
  genre: string;
  sport: string;
  league: string;
  badge: string;
  theme: PosterTheme;
  leagueLogoCode?: string;
  footer: string;
}

export const ESPN_METADATA_FEEDS: EspnLeagueFeed[] = [
  { genre: "Premier League", sport: "soccer", league: "eng.1", badge: "PREMIER LEAGUE", theme: "pl", leagueLogoCode: "ld/23", footer: "OPENSPORTS · MATCHDAY" },
  { genre: "Champions League", sport: "soccer", league: "uefa.champions", badge: "CHAMPIONS LEAGUE", theme: "ucl", leagueLogoCode: "ld/2", footer: "OPENSPORTS · MATCHDAY" },
  { genre: "La Liga", sport: "soccer", league: "esp.1", badge: "LA LIGA", theme: "laliga", leagueLogoCode: "ld/15", footer: "OPENSPORTS · MATCHDAY" },
  { genre: "Serie A", sport: "soccer", league: "ita.1", badge: "SERIE A", theme: "seriea", leagueLogoCode: "ld/12", footer: "OPENSPORTS · MATCHDAY" },
  { genre: "Bundesliga", sport: "soccer", league: "ger.1", badge: "BUNDESLIGA", theme: "bundesliga", leagueLogoCode: "ld/10", footer: "OPENSPORTS · MATCHDAY" },
  { genre: "Ligue 1", sport: "soccer", league: "fra.1", badge: "LIGUE 1", theme: "ligue1", leagueLogoCode: "ld/9", footer: "OPENSPORTS · MATCHDAY" },
  { genre: "UFC", sport: "mma", league: "ufc", badge: "UFC", theme: "ufc", leagueLogoCode: "lg/ufc", footer: "OPENSPORTS · FIGHT CARD" },
  { genre: "Formula 1", sport: "racing", league: "f1", badge: "FORMULA 1", theme: "f1", leagueLogoCode: "lg/f1", footer: "OPENSPORTS · GRAND PRIX" },
  { genre: "NBA", sport: "basketball", league: "nba", badge: "NBA", theme: "nba", leagueLogoCode: "lg/nba", footer: "OPENSPORTS · FULL GAME" },
  { genre: "NFL", sport: "football", league: "nfl", badge: "NFL", theme: "nfl", leagueLogoCode: "lg/nfl", footer: "OPENSPORTS · FULL GAME" },
  { genre: "NHL", sport: "hockey", league: "nhl", badge: "NHL", theme: "nhl", leagueLogoCode: "lg/nhl", footer: "OPENSPORTS · FULL GAME" },
];

// Kept lean (<=10 feeds per domain) so cold-cache fetches stay well below Cloudflare Free Tier's 50-subrequest limit
const DOMAIN_ENDPOINTS: Record<SportDomain, string[]> = {
  soccer: [
    "soccer/eng.1",
    "soccer/uefa.champions",
    "soccer/esp.1",
    "soccer/ita.1",
    "soccer/ger.1",
    "soccer/fra.1",
    "soccer/eng.2",
    "soccer/ned.1",
    "soccer/por.1",
    "soccer/sco.1",
  ],
  nba: ["basketball/nba", "basketball/mens-college-basketball"],
  nfl: ["football/nfl", "football/college-football"],
  nhl: ["hockey/nhl"],
};

export const LEAGUE_LOGO_CODES: Record<string, string> = {
  "PREMIER LEAGUE": "ld/23",
  "CHAMPIONS LEAGUE": "ld/2",
  "EUROPA LEAGUE": "ld/2310",
  "CONFERENCE LEAGUE": "ld/2310",
  "LA LIGA": "ld/15",
  "SERIE A": "ld/12",
  BUNDESLIGA: "ld/10",
  "LIGUE 1": "ld/9",
  "FA CUP": "ld/40",
  "EFL CUP": "ld/41",
  "COPA DEL REY": "l/80",
  "DOMESTIC CUP": "ld/40",
  CHAMPIONSHIP: "l/24",
  EREDIVISIE: "l/11",
  "LIGA PORTUGAL": "l/14",
  "SUPER LIG": "l/18",
  MLS: "l/19",
  NBA: "lg/nba",
  NFL: "lg/nfl",
  NHL: "lg/nhl",
  UFC: "lg/ufc",
  MMA: "lg/ufc",
  "FORMULA 1": "lg/f1",
  "FORMULA 1 · 4K": "lg/f1",
};

const TEAM_ALIASES: Record<string, string> = {
  "man utd": "manchester united",
  "man united": "manchester united",
  "man city": "manchester city",
  spurs: "tottenham hotspur",
  tottenham: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  brighton: "brighton hove albion",
  "west ham": "west ham united",
  newcastle: "newcastle united",
  "nottm forest": "nottingham forest",
  "nott forest": "nottingham forest",
  bournemouth: "afc bournemouth",
  "bayern munchen": "bayern munich",
  "fc bayern munchen": "bayern munich",
  "fc bayern munich": "bayern munich",
  psg: "paris saint germain",
  "paris sg": "paris saint germain",
  "inter milan": "internazionale",
  inter: "internazionale",
  "ac milan": "ac milan",
  milan: "ac milan",
  "athletic bilbao": "athletic club",
  "atletico de madrid": "atletico madrid",
  "real betis balompie": "real betis",
  "celta vigo": "celta de vigo",
  "deportivo la coruna": "deportivo",
  "deportivo de la coruna": "deportivo",
  "olympique lyonnais": "lyon",
  "olympique marseille": "marseille",
  "olympique de marseille": "marseille",
  "sporting cp": "sporting lisbon",
  sporting: "sporting cp",
  "bayer 04 leverkusen": "bayer leverkusen",
  "borussia mgladbach": "borussia monchengladbach",
  "sheffield utd": "sheffield united",
  leeds: "leeds united",
  leicester: "leicester city",
  ipswich: "ipswich town",
  "nc state": "nc state wolfpack",
};

// Generic single-word nicknames shared by many college/pro teams — never index standalone
const AMBIGUOUS_SINGLE_NAMES = new Set([
  "tigers",
  "wildcats",
  "bulldogs",
  "eagles",
  "lions",
  "bears",
  "hawks",
  "wolves",
  "panthers",
  "cougars",
  "huskies",
  "knights",
  "pirates",
  "owls",
  "bulls",
  "aggies",
  "cardinals",
  "mustangs",
  "spartans",
  "trojans",
  "rebels",
  "rams",
  "falcons",
  "bobcats",
  "jaguars",
  "vikings",
  "warriors",
  "hornets",
  "united",
  "city",
  "athletic",
]);

const RESERVE_OR_WOMEN_RE = /\b(w|women|womens|fem|femenino|feminine|ladies|u19|u21|u23|ii|b)\b/i;

export function normalizeTeamKey(raw: string): string {
  return raw
    .replace(/ø/gi, "o")
    .replace(/ł/gi, "l")
    .replace(/đ/gi, "d")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(fc|cf|sc|ac|as|sv|vfb|vfl|ss|ssc|ud|cd|rc|rcd|fk|sk|if|bk|club|de|sad|calcio)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractLogoCode(href?: string): string | null {
  if (!href) return null;
  const m = href.match(/\/i\/teamlogos\/(soccer|nba|nfl|nhl|ncaa)\/500\/([a-z0-9_-]+)\.png/i);
  if (!m) return null;
  const cat = m[1].toLowerCase() === "soccer" ? "s" : m[1].toLowerCase();
  return `${cat}/${m[2].toLowerCase()}`;
}

export function resolveSafeEspnImageUrl(code: string, size: number): string | null {
  if (!/^[a-z]{1,4}\/[a-z0-9_-]{1,24}$/i.test(code)) return null;
  const [rawPrefix, rawId] = code.split("/");
  const prefix = rawPrefix.toLowerCase();
  const id = rawId.toLowerCase();
  const w = Math.max(48, Math.min(260, Math.round(size)));
  let path = "";
  switch (prefix) {
    case "s":
      path = `/i/teamlogos/soccer/500/${id}.png`;
      break;
    case "nba":
    case "nfl":
    case "nhl":
    case "ncaa":
      path = `/i/teamlogos/${prefix}/500/${id}.png`;
      break;
    case "ld":
      path = `/i/leaguelogos/soccer/500-dark/${id}.png`;
      break;
    case "l":
      path = `/i/leaguelogos/soccer/500/${id}.png`;
      break;
    case "lg":
      path = `/i/teamlogos/leagues/500/${id}.png`;
      break;
    default:
      return null;
  }
  return `https://a.espncdn.com/combiner/i?img=${encodeURIComponent(path)}&w=${w}&h=${w}`;
}

export function cleanColor(hex?: string): string | undefined {
  if (!hex) return undefined;
  const c = hex.replace(/^#/, "").trim();
  if (!/^[0-9a-f]{6}$/i.test(c)) return undefined;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum < 22 || lum > 240) return undefined;
  return c.toLowerCase();
}

export type TeamIndex = Record<string, TeamVisual>;

const ROSTER_CACHE_TTL = 86400; // 24h per individual league feed
const MEM_ROSTER_TTL_MS = 6 * 3600 * 1000;
const leagueRosterMem = new Map<string, { data: EspnRosterApi; exp: number }>();

async function fetchLeagueRosterCached(
  endpoint: string,
  ctx: ExecutionContext,
): Promise<EspnRosterApi | null> {
  const now = Date.now();
  const memHit = leagueRosterMem.get(endpoint);
  if (memHit && memHit.exp > now) return memHit.data;

  const cache = caches.default;
  const cacheReq = new Request(
    `https://cache.opensports.internal/espn-league-v2/${encodeURIComponent(endpoint)}`,
  );
  const cached = await cache.match(cacheReq);
  if (cached) {
    try {
      const parsed = (await cached.json()) as EspnRosterApi;
      leagueRosterMem.set(endpoint, { data: parsed, exp: now + MEM_ROSTER_TTL_MS });
      return parsed;
    } catch {
      // fall through
    }
  }

  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${endpoint}/teams?limit=400`, {
      headers: { "User-Agent": "OpenSports/0.2" },
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as EspnRosterApi;
    if ((data?.sports?.[0]?.leagues?.[0]?.teams?.length ?? 0) > 0) {
      leagueRosterMem.set(endpoint, { data, exp: now + MEM_ROSTER_TTL_MS });
      ctx.waitUntil(
        cache.put(
          cacheReq,
          new Response(JSON.stringify(data), {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": `public, max-age=${ROSTER_CACHE_TTL}`,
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

export async function getTeamIndex(
  domain: SportDomain,
  ctx: ExecutionContext,
): Promise<TeamIndex> {
  const endpoints = DOMAIN_ENDPOINTS[domain];
  const index: TeamIndex = {};

  // Each league feed caches independently so one transient failure never poisons the entire domain
  const results = await Promise.all(endpoints.map((ep) => fetchLeagueRosterCached(ep, ctx)));

  for (const data of results) {
    const teams = data?.sports?.[0]?.leagues?.[0]?.teams ?? [];
    for (const entry of teams) {
      const t = entry.team;
      if (!t?.displayName) continue;
      const logoCode = extractLogoCode(t.logos?.[0]?.href);
      if (!logoCode) continue;

      const color = cleanColor(t.color) ?? cleanColor(t.alternateColor);
      const vis: TeamVisual = {
        logoCode,
        color,
        displayName: t.displayName,
      };

      const keys = new Set<string>();
      for (const candidate of [t.displayName, t.shortDisplayName]) {
        if (!candidate) continue;
        const norm = normalizeTeamKey(candidate);
        if (norm.length >= 3 && !AMBIGUOUS_SINGLE_NAMES.has(norm)) keys.add(norm);
        const rawLower = candidate
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (rawLower.length >= 3 && !AMBIGUOUS_SINGLE_NAMES.has(rawLower)) keys.add(rawLower);
      }

      // Only add short nickname when unambiguous (e.g., "Lakers", "Celtics", "Arsenal")
      if (t.name) {
        const nickNorm = normalizeTeamKey(t.name);
        if (nickNorm.length >= 4 && !AMBIGUOUS_SINGLE_NAMES.has(nickNorm)) {
          keys.add(nickNorm);
        }
      }

      for (const k of keys) {
        if (!index[k]) index[k] = vis;
      }
    }
  }

  return index;
}

export function lookupTeamVisual(index: TeamIndex, rawTeamName?: string): TeamVisual | null {
  if (!rawTeamName) return null;
  // Strip leading NCAA/AP ranking numbers like "6 Duke Blue Devils"
  const stripped = rawTeamName.replace(/^\d{1,2}\s+/, "").trim();
  const isReserveOrWomen = RESERVE_OR_WOMEN_RE.test(stripped);

  const rawLower = stripped
    .replace(/ø/gi, "o")
    .replace(/ł/gi, "l")
    .replace(/đ/gi, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const aliasTarget = TEAM_ALIASES[rawLower];
  if (aliasTarget) {
    const aliased = index[aliasTarget] ?? index[normalizeTeamKey(aliasTarget)];
    if (aliased) return aliased;
  }

  if (index[rawLower]) return index[rawLower];
  const norm = normalizeTeamKey(stripped);
  if (index[norm]) return index[norm];
  if (TEAM_ALIASES[norm]) {
    const a2 = index[TEAM_ALIASES[norm]] ?? index[normalizeTeamKey(TEAM_ALIASES[norm])];
    if (a2) return a2;
  }

  // Strict guarded fallback: avoid matching women's/reserve squads to men's squads,
  // and avoid matching "North Carolina State" to "North Carolina"
  if (!isReserveOrWomen && norm.length >= 5) {
    const hasStateWord = /\bstate\b/.test(norm);
    for (const [k, v] of Object.entries(index)) {
      if (k.length < 5) continue;
      if (hasStateWord !== /\bstate\b/.test(k)) continue;
      if (norm === k) return v;
      if (norm.includes(k) && k.length >= norm.length * 0.8) {
        return v;
      }
    }
  }
  return null;
}

export function getLeagueLogoCode(leagueLabel: string): string | undefined {
  const upper = leagueLabel.toUpperCase();
  if (upper.startsWith("UFC")) return "lg/ufc";
  return LEAGUE_LOGO_CODES[upper];
}

// Verified multi-sport European clubs whose basketball section shares the same official club crest
// as their football section in ESPN's soccer index. Deliberately excludes separate basketball clubs
// (e.g. Virtus Bologna ≠ Bologna FC, Olimpia Milan ≠ AC Milan, Valencia Basket ≠ Valencia CF).
const EUROLEAGUE_MULTISPORT_SOCCER_KEYS: Record<string, string> = {
  barcelona: "barcelona",
  "real madrid": "real madrid",
  "bayern munich": "bayern munich",
  "bayern munchen": "bayern munich",
  fenerbahce: "fenerbahce",
  "fenerbahce istanbul": "fenerbahce",
  "fenerbahce beko": "fenerbahce",
  olympiacos: "olympiacos",
  "olympiacos piraeus": "olympiacos",
  panathinaikos: "panathinaikos",
  "panathinaikos athens": "panathinaikos",
  "panathinaikos aktor": "panathinaikos",
  besiktas: "besiktas",
  "besiktas istanbul": "besiktas",
  monaco: "monaco",
  "as monaco": "monaco",
};

export function lookupEuroleagueClubVisual(
  soccerIndex: TeamIndex,
  rawTeamName?: string,
): TeamVisual | null {
  if (!rawTeamName) return null;
  const norm = normalizeTeamKey(rawTeamName);
  const soccerKey = EUROLEAGUE_MULTISPORT_SOCCER_KEYS[norm];
  if (!soccerKey) return null;
  return soccerIndex[soccerKey] ?? null;
}

export interface EspnUfcEvent {
  label: string;
  isoDate: string;
  ppvNum?: number;
  isFightNight: boolean;
  fighterTokens: string[];
}

interface EspnUfcScoreboardApi {
  leagues?: Array<{
    calendar?: Array<{
      label?: string;
      startDate?: string;
    }>;
  }>;
}

const UFC_STOP_TOKENS = new Set([
  "ufc",
  "mma",
  "fight",
  "night",
  "ppv",
  "full",
  "card",
  "event",
  "main",
  "prelims",
  "early",
  "and",
  "the",
  "vs",
  "vo",
  "french",
  "truefrench",
  "vostfr",
  "multi",
  "road",
  "series",
  "contender",
  "espn",
  "abc",
  "fox",
]);

export function extractUfcFighterTokens(raw: string): string[] {
  const folded = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/\bo\s+([a-z]{4,})\b/g, "o$1")
    .replace(/[^a-z0-9\s]/g, " ");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of folded.split(/\s+/)) {
    if (!tok || tok.length < 3 || /^\d+$/.test(tok) || UFC_STOP_TOKENS.has(tok)) continue;
    if (!seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  return out;
}

function parseEspnUfcCalendarEntry(label: string, startDate: string): EspnUfcEvent | null {
  const isoDate = startDate.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  if (!label || !isoDate) return null;
  const cleanLabel = label.trim();
  const isFightNight = /\bfight\s+night\b/i.test(cleanLabel);
  const ppvMatch = !isFightNight ? cleanLabel.match(/\bufc\s+(\d{2,4})\b/i) : null;
  const ppvNum = ppvMatch ? Number(ppvMatch[1]) : undefined;
  const headlinerPart = cleanLabel.includes(":")
    ? cleanLabel.slice(cleanLabel.indexOf(":") + 1)
    : cleanLabel;
  return {
    label: cleanLabel,
    isoDate,
    ppvNum,
    isFightNight,
    fighterTokens: extractUfcFighterTokens(headlinerPart),
  };
}

let ufcCalMem: { key: string; data: EspnUfcEvent[]; exp: number } | null = null;

export async function getEspnUfcCalendar(ctx: ExecutionContext): Promise<EspnUfcEvent[]> {
  const currentYear = new Date().getUTCFullYear();
  const years = [currentYear, currentYear - 1, currentYear - 2];
  const calKey = years.join("-");
  const now = Date.now();
  if (ufcCalMem && ufcCalMem.key === calKey && ufcCalMem.exp > now) {
    return ufcCalMem.data;
  }

  const cache = caches.default;
  const cacheReq = new Request(
    `https://cache.opensports.internal/espn-ufc-cal-v1/${calKey}`,
  );
  const cached = await cache.match(cacheReq);
  if (cached) {
    try {
      const parsed = (await cached.json()) as EspnUfcEvent[];
      ufcCalMem = { key: calKey, data: parsed, exp: now + MEM_ROSTER_TTL_MS };
      return parsed;
    } catch {
      // fall through
    }
  }

  const payloads = await Promise.all(
    years.map(async (yr) => {
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=${yr}`,
          {
            headers: { "User-Agent": "OpenSports/0.2" },
            redirect: "manual",
            signal: AbortSignal.timeout(7000),
          },
        );
        if (!res.ok) return null;
        return (await res.json()) as EspnUfcScoreboardApi;
      } catch {
        return null;
      }
    }),
  );

  const byKey = new Map<string, EspnUfcEvent>();
  for (const data of payloads) {
    const entries = data?.leagues?.[0]?.calendar ?? [];
    for (const item of entries) {
      if (!item.label || !item.startDate) continue;
      const parsed = parseEspnUfcCalendarEntry(item.label, item.startDate);
      if (!parsed) continue;
      const key = `${parsed.isoDate}|${parsed.label.toLowerCase()}`;
      if (!byKey.has(key)) byKey.set(key, parsed);
    }
  }

  const events = [...byKey.values()].sort((a, b) => a.isoDate.localeCompare(b.isoDate));
  if (events.length > 0) {
    ufcCalMem = { key: calKey, data: events, exp: Date.now() + MEM_ROSTER_TTL_MS };
    ctx.waitUntil(
      cache.put(
        cacheReq,
        new Response(JSON.stringify(events), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${ROSTER_CACHE_TTL}`,
          },
        }),
      ),
    );
  }
  return events;
}

function fighterTokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
  return false;
}

export function lookupEspnUfcEvent(
  calendar: EspnUfcEvent[],
  rawTitle: string,
  parsedIsoDate?: string,
): EspnUfcEvent | null {
  if (!calendar.length || !rawTitle) return null;
  if (/\b(bjj|road\s+to\s+ufc|contender\s+series|one\s+friday|fame\s+mma|prime\s+mma)\b/i.test(rawTitle)) {
    return null;
  }
  const isQueryFn = /\bfight\s+night\b/i.test(rawTitle);
  if (!isQueryFn) {
    const freedomMatch = rawTitle.match(/\bufc\s+freedom\s+(\d{2,4})\b/i);
    if (freedomMatch) {
      const target = `ufc freedom ${freedomMatch[1]}`;
      const hit = calendar.find((e) => e.label.toLowerCase().includes(target));
      if (hit) return hit;
    }
    const ppvMatch = rawTitle.match(/\bufc\s+(\d{2,4})\b/i);
    if (ppvMatch) {
      const ppvNum = Number(ppvMatch[1]);
      const exactPpv = calendar.find((e) => e.ppvNum === ppvNum);
      if (exactPpv) return exactPpv;
    }
  }

  const queryTokens = extractUfcFighterTokens(rawTitle);
  if (queryTokens.length < 2) return null;

  const yearHint = parsedIsoDate?.slice(0, 4) ?? rawTitle.match(/\b(202\d)\b/)?.[1];
  let best: EspnUfcEvent | null = null;
  let bestScore = 0;

  for (const ev of calendar) {
    if (ev.fighterTokens.length < 2) continue;
    let matched = 0;
    for (const et of ev.fighterTokens) {
      if (queryTokens.some((qt) => fighterTokensMatch(qt, et))) {
        matched++;
      }
    }
    if (matched < 2) continue;
    let score = matched * 100;
    if (isQueryFn === ev.isFightNight) score += 25;
    if (yearHint && ev.isoDate.startsWith(yearHint)) score += 15;
    if (score > bestScore || (score === bestScore && best && ev.isoDate > best.isoDate)) {
      bestScore = score;
      best = ev;
    }
  }
  if (best) return best;

  // Date-anchored late-replacement fallback (±1 day + at least 1 matching fighter surname)
  if (parsedIsoDate) {
    const targetMs = Date.parse(`${parsedIsoDate}T00:00:00Z`);
    if (Number.isFinite(targetMs)) {
      for (const ev of calendar) {
        const evMs = Date.parse(`${ev.isoDate}T00:00:00Z`);
        if (Math.abs(evMs - targetMs) <= 86400_000) {
          const anyFighterMatch = ev.fighterTokens.some((et) =>
            queryTokens.some((qt) => fighterTokensMatch(qt, et)),
          );
          if (anyFighterMatch) return ev;
        }
      }
    }
  }
  return null;
}

export interface OfficialUfcArtwork {
  imdbId?: string;
  poster?: string;
  background?: string;
}

export interface SubrequestBudget {
  remaining: number;
}

const NON_MAIN_UFC_META_RE =
  /\b(countdown|embedded|prelims|weigh[\s-]?in|press\s*conf|post[\s-]?fight|free\s*fight|preview|road\s+to|cosm|shared\s+reality)\b/i;

const ufcArtMem = new Map<string, { data: OfficialUfcArtwork; exp: number }>();

export function normalizeMetaHubUrl(raw: unknown, kind: "poster" | "background"): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!/^https:\/\/(?:images|live)\.metahub\.space\/(?:poster|background)\/[a-z]+\/tt\d{5,12}\/img$/i.test(trimmed)) {
    return undefined;
  }
  const normalized = trimmed.replace(/^https:\/\/live\.metahub\.space\//i, "https://images.metahub.space/");
  return kind === "poster" ? normalized.replace(/\/poster\/small\//i, "/poster/medium/") : normalized;
}

/**
 * Resolves official UFC event posters & 16:9 hero backdrops via Cinemeta (/meta/movie)
 * using direct cinemeta-live (zero 307 redirects, 1 subrequest when IMDb ID is known, 2 when
 * resolving a numbered PPV; cached in-isolate + edge for 7 days on hits / 6h on misses).
 */
export async function resolveOfficialUfcArtwork(
  title: string,
  existingImdbId: string | undefined,
  ctx: ExecutionContext,
  budget?: SubrequestBudget,
): Promise<OfficialUfcArtwork> {
  const safeExisting = existingImdbId && /^tt\d{5,12}$/.test(existingImdbId) ? existingImdbId : undefined;
  const ppvMatch = !safeExisting ? title.match(/\b(UFC\s+\d{2,4})\b/i) : null;
  if (!safeExisting && !ppvMatch) {
    return {};
  }

  const normKey = (safeExisting || ppvMatch![1]).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 64);
  const now = Date.now();
  const memHit = ufcArtMem.get(normKey);
  if (memHit && memHit.exp > now) {
    return memHit.data;
  }

  const cache = caches.default;
  const cacheReq = new Request(`https://cache.opensports.internal/ufc-art-v1/${normKey}`);
  const hit = await cache.match(cacheReq);
  if (hit) {
    try {
      const parsed = (await hit.json()) as OfficialUfcArtwork;
      if (ufcArtMem.size > 240) ufcArtMem.clear();
      ufcArtMem.set(normKey, { data: parsed, exp: now + 6 * 3600 * 1000 });
      return parsed;
    } catch {
      // fall through
    }
  }

  const neededSubreqs = safeExisting ? 1 : 2;
  if (budget) {
    if (budget.remaining < neededSubreqs) {
      return safeExisting ? { imdbId: safeExisting } : {};
    }
    budget.remaining -= neededSubreqs;
  }

  let imdbId = safeExisting;
  let hadTransientError = false;
  if (!imdbId && ppvMatch) {
    try {
      const q = ppvMatch[1].replace(/\s+/g, " ");
      const res = await fetch(
        `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(q)}.json`,
        { headers: { "User-Agent": "OpenSports/0.2" }, redirect: "manual", signal: AbortSignal.timeout(5500) },
      );
      if (res.ok) {
        const data = (await res.json()) as { metas?: Array<{ id?: string; name?: string }> };
        const exactRe = new RegExp(`\\b${q.replace(/\s+/g, "\\s+")}\\b`, "i");
        const candidates = (data.metas ?? []).filter(
          (m) => m.id && /^tt\d{5,12}$/.test(m.id) && m.name && exactRe.test(m.name),
        );
        const preferred = candidates.find((m) => !NON_MAIN_UFC_META_RE.test(m.name ?? "")) ?? candidates[0];
        if (preferred?.id) imdbId = preferred.id;
      } else {
        hadTransientError = true;
      }
    } catch {
      hadTransientError = true;
    }
  }

  const result: OfficialUfcArtwork = { imdbId };
  if (imdbId) {
    try {
      const metaRes = await fetch(`https://cinemeta-live.strem.io/meta/movie/${imdbId}.json`, {
        headers: { "User-Agent": "OpenSports/0.2" },
        redirect: "manual",
        signal: AbortSignal.timeout(5500),
      });
      if (metaRes.ok) {
        const payload = (await metaRes.json()) as { meta?: { poster?: string; background?: string } };
        const poster = normalizeMetaHubUrl(payload.meta?.poster, "poster");
        const background = normalizeMetaHubUrl(payload.meta?.background, "background");
        if (poster) result.poster = poster;
        if (background) result.background = background;
      } else if (metaRes.status !== 404) {
        hadTransientError = true;
      }
    } catch {
      hadTransientError = true;
    }
  }

  if (!hadTransientError || result.poster || result.background) {
    const ttl = result.poster || result.background ? 604800 : 21600;
    if (ufcArtMem.size > 240) ufcArtMem.clear();
    ufcArtMem.set(normKey, { data: result, exp: now + ttl * 1000 });
    ctx.waitUntil(
      cache.put(
        cacheReq,
        new Response(JSON.stringify(result), {
          headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttl}` },
        }),
      ),
    );
  }
  return result;
}

export function inferDomainAndThemeFromLeague(league?: string, sport?: string): {
  domain: SportDomain | null;
  theme: PosterTheme;
  badge: string;
} {
  const s = `${league ?? ""} ${sport ?? ""}`.toLowerCase();
  if (/premier\s+league|\bepl\b|eng\.1/.test(s)) return { domain: "soccer", theme: "pl", badge: "PREMIER LEAGUE" };
  if (/champions\s+league|\bucl\b|uefa/.test(s)) return { domain: "soccer", theme: "ucl", badge: "CHAMPIONS LEAGUE" };
  if (/la\s*liga|esp\.1/.test(s)) return { domain: "soccer", theme: "laliga", badge: "LA LIGA" };
  if (/serie\s*a|ita\.1/.test(s)) return { domain: "soccer", theme: "seriea", badge: "SERIE A" };
  if (/bundesliga|ger\.1/.test(s)) return { domain: "soccer", theme: "bundesliga", badge: "BUNDESLIGA" };
  if (/ligue\s*1|fra\.1/.test(s)) return { domain: "soccer", theme: "ligue1", badge: "LIGUE 1" };
  if (/cup|copa|pokal/.test(s)) return { domain: "soccer", theme: "cup", badge: (league ?? "CUP").toUpperCase() };
  if (/ufc|mma/.test(s)) return { domain: null, theme: "ufc", badge: "UFC" };
  if (/boxing/.test(s)) return { domain: null, theme: "boxing", badge: "BOXING" };
  if (/motogp/.test(s)) return { domain: null, theme: "motogp", badge: "MOTOGP" };
  if (/formula\s*1|\bf1\b|racing/.test(s)) return { domain: null, theme: "f1", badge: "FORMULA 1" };
  if (/nba|basketball|euroleague|ncaa\s+basketball/.test(s)) return { domain: "nba", theme: "nba", badge: (league ?? "NBA").toUpperCase() };
  if (/nfl|ncaa\s+football|gridiron/.test(s)) return { domain: "nfl", theme: "nfl", badge: (league ?? "NFL").toUpperCase() };
  if (/nhl|hockey/.test(s)) return { domain: "nhl", theme: "nhl", badge: "NHL" };
  if (/tennis|atp|wta/.test(s)) return { domain: null, theme: "tennis", badge: "TENNIS" };
  if (/soccer|football|scottish|eredivisie|portugal|mls/.test(s)) return { domain: "soccer", theme: "football", badge: (league ?? "FOOTBALL").toUpperCase() };
  // Never default unknown/omitted leagues to 10 soccer roster fetches
  return { domain: null, theme: "other", badge: (league ?? "SPORTS VOD").toUpperCase() };
}

function espnDateStamp(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function buildReleaseSearchContext(opts: {
  competition: string;
  sport: string;
  title: string;
  home?: string;
  away?: string;
  dateIso?: string;
}): ExperimentalSportsSearchContext {
  const year = opts.dateIso?.slice(0, 4) ?? "";
  const ymd = opts.dateIso?.slice(0, 10) ?? "";
  const queries = new Set<string>();
  if (opts.home && opts.away) {
    queries.add(`${opts.home} vs ${opts.away}${ymd ? ` ${ymd}` : ""}`);
    queries.add(`${opts.home} ${opts.away} ${opts.competition}${year ? ` ${year}` : ""}`);
    queries.add(`${opts.away} vs ${opts.home}${ymd ? ` ${ymd}` : ""}`);
  } else {
    queries.add(`${opts.title}${year && !opts.title.includes(year) ? ` ${year}` : ""}`);
    queries.add(`${opts.competition} ${opts.title}`.trim());
  }
  return {
    competition: opts.competition,
    sport: opts.sport,
    dateIso: ymd || undefined,
    participants: [opts.home, opts.away].filter((x): x is string => Boolean(x)),
    releaseQueries: Array.from(queries),
  };
}

function mapEspnEventToMeta(
  origin: string,
  feed: EspnLeagueFeed,
  ev: EspnScoreboardEvent,
): { meta: StremioMeta; stateRank: number; sortTs: number } | null {
  if (!ev.id) return null;
  const comp = ev.competitions?.[0];
  const competitors = comp?.competitors ?? [];
  const homeComp = competitors.find((c) => c.homeAway === "home") ?? competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === "away") ?? competitors[1];

  const isTeamSport = feed.sport !== "mma" && feed.sport !== "racing";
  const home = isTeamSport ? homeComp?.team?.displayName : undefined;
  const away = isTeamSport ? awayComp?.team?.displayName : undefined;

  const title = home && away ? `${home} vs ${away}` : ev.name ?? "";
  if (!title) return null;

  const rawDate = ev.date ?? comp?.date;
  const dateIso = rawDate?.slice(0, 10);
  const shortDate = formatShortDate(dateIso);
  const venue = comp?.venue?.fullName;
  const broadcasts = (comp?.broadcasts ?? []).flatMap((b) => b.names ?? []).slice(0, 3);
  const statusObj = ev.status?.type ?? comp?.status?.type;
  const statusDetail = statusObj?.shortDetail ?? statusObj?.description ?? "";
  const state = statusObj?.state ?? "";

  const params = new URLSearchParams();
  params.set("t", feed.theme);
  params.set("b", feed.badge);
  params.set("l1", (home ?? title).slice(0, 64));
  if (away) params.set("l2", away.slice(0, 64));
  if (shortDate) params.set("d", shortDate);
  params.set("f", feed.footer);
  if (home) params.set("m1", clubMonogram(home));
  if (away) params.set("m2", clubMonogram(away));
  if (!isTeamSport) params.set("p", feed.sport === "racing" ? "GRAND PRIX" : "FIGHT CARD");

  const c1 = extractLogoCode(homeComp?.team?.logo ?? homeComp?.team?.logos?.[0]?.href);
  const c2 = extractLogoCode(awayComp?.team?.logo ?? awayComp?.team?.logos?.[0]?.href);
  const h1 = cleanColor(homeComp?.team?.color) ?? cleanColor(homeComp?.team?.alternateColor);
  const h2 = cleanColor(awayComp?.team?.color) ?? cleanColor(awayComp?.team?.alternateColor);
  if (c1) params.set("c1", c1);
  if (c2) params.set("c2", c2);
  if (h1) params.set("h1", h1);
  if (h2) params.set("h2", h2);
  if (feed.leagueLogoCode) params.set("lg", feed.leagueLogoCode);
  params.set("v", "10");

  const qs = params.toString();
  const descParts = [
    `${feed.badge}${shortDate ? ` · ${shortDate}` : ""}`,
    statusDetail || null,
    venue ? `Venue: ${venue}` : null,
    broadcasts.length ? `Broadcast: ${broadcasts.join(", ")}` : null,
  ].filter(Boolean);

  const searchCtx = buildReleaseSearchContext({
    competition: feed.badge,
    sport: feed.sport,
    title,
    home,
    away,
    dateIso,
  });

  // Sort live/completed recent fixtures before future unplayed games
  const stateRank = state === "in" ? 0 : state === "post" || statusObj?.completed ? 1 : 2;
  const sortTs = rawDate ? Date.parse(rawDate) || 0 : 0;

  return {
    stateRank,
    sortTs,
    meta: {
      id: `espn:${feed.sport}:${feed.league}:${ev.id}`,
      type: "movie",
      name: title,
      poster: `${origin}/api/v1/poster.png?${qs}`,
      background: `${origin}/api/v1/banner.png?${qs}`,
      posterShape: "poster",
      releaseInfo: shortDate || undefined,
      released: rawDate,
      description: descParts.join(" — "),
      genres: [feed.genre, "Sports"],
      sportsSearchContext: searchCtx,
    },
  };
}

async function fetchEspnScoreboardCached(
  sport: string,
  league: string,
  dateStamp: string | undefined,
  ctx: ExecutionContext,
): Promise<EspnScoreboardEvent[]> {
  const cache = caches.default;
  const tag = dateStamp ?? "current";
  const cacheKey = new Request(
    `https://cache.opensports.internal/espn-sb-v2/${sport}/${league}/${tag}`,
  );
  const hit = await cache.match(cacheKey);
  if (hit) {
    try {
      const parsed = (await hit.json()) as EspnScoreboardApi;
      return parsed.events ?? [];
    } catch {
      // fall through
    }
  }

  try {
    const qs = dateStamp ? `?dates=${dateStamp}` : "";
    const url = `https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/scoreboard${qs}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "OpenSports/0.1" },
      redirect: "manual",
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as EspnScoreboardApi;
    ctx.waitUntil(
      cache.put(
        cacheKey,
        new Response(JSON.stringify(data), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=900",
          },
        }),
      ),
    );
    return data.events ?? [];
  } catch {
    return [];
  }
}

/**
 * Sports fixture catalog powered by ESPN's public scoreboard endpoints.
 * Unknown genres return [] immediately (zero outbound fetches).
 */
export async function getEspnMetadataCatalog(
  origin: string,
  ctx: ExecutionContext,
  genre?: string,
): Promise<StremioMeta[]> {
  const g = (genre ?? "").trim().toLowerCase();
  const isSingleLeague = Boolean(g && g !== "all");
  const feeds = !isSingleLeague
    ? ESPN_METADATA_FEEDS
    : ESPN_METADATA_FEEDS.filter((f) => f.genre.toLowerCase() === g);

  // Unknown genre -> return empty without fanning out unrelated fetches
  if (feeds.length === 0) return [];

  const now = new Date();
  const extraDays: Array<string | undefined> = isSingleLeague
    ? [
        undefined,
        espnDateStamp(new Date(now.getTime() - 1 * 86400_000)),
        espnDateStamp(new Date(now.getTime() - 2 * 86400_000)),
        espnDateStamp(new Date(now.getTime() - 3 * 86400_000)),
      ]
    : [undefined];

  const tasks: Array<Promise<Array<{ meta: StremioMeta; stateRank: number; sortTs: number }>>> = [];
  for (const feed of feeds) {
    for (const day of extraDays) {
      tasks.push(
        fetchEspnScoreboardCached(feed.sport, feed.league, day, ctx).then((events) =>
          events
            .map((ev) => mapEspnEventToMeta(origin, feed, ev))
            .filter((m): m is NonNullable<typeof m> => m !== null),
        ),
      );
    }
  }

  const chunks = await Promise.all(tasks);
  const seen = new Set<string>();
  const flat: Array<{ meta: StremioMeta; stateRank: number; sortTs: number }> = [];
  for (const entry of chunks.flat()) {
    if (seen.has(entry.meta.id)) continue;
    seen.add(entry.meta.id);
    flat.push(entry);
  }

  // Deterministic ordering: Live (0) -> Recent Completed (1, newest first) -> Upcoming (2, soonest first)
  flat.sort((a, b) => {
    if (a.stateRank !== b.stateRank) return a.stateRank - b.stateRank;
    if (a.stateRank === 2) return a.sortTs - b.sortTs;
    return b.sortTs - a.sortTs;
  });
  return flat.slice(0, 100).map((x) => x.meta);
}

/**
 * Resolves a single `espn:<sport>:<league>:<eventId>` item cleanly using at most 2 outbound requests
 * (never fanning out across unrelated leagues).
 */
export async function resolveEspnEventMeta(
  origin: string,
  ctx: ExecutionContext,
  id: string,
): Promise<StremioMeta | null> {
  const parts = id.split(":");
  if (parts.length !== 4 || parts[0] !== "espn") return null;
  const [, sport, league, eventId] = parts;
  if (!/^[a-z]+$/.test(sport) || !/^[a-z0-9._-]+$/i.test(league) || !/^\d+$/.test(eventId)) {
    return null;
  }

  const feed =
    ESPN_METADATA_FEEDS.find((f) => f.sport === sport && f.league === league) ?? {
      genre: league.toUpperCase(),
      sport,
      league,
      badge: league.toUpperCase(),
      theme: inferDomainAndThemeFromLeague(league, sport).theme,
      footer: "OPENSPORTS · EVENT",
    };

  // 1. Check current scoreboard cache for this exact league only (1 subrequest)
  const currentEvents = await fetchEspnScoreboardCached(sport, league, undefined, ctx);
  const match = currentEvents.find((ev) => ev.id === eventId);
  if (match) {
    return mapEspnEventToMeta(origin, feed, match)?.meta ?? null;
  }

  // 2. Cached single-event summary lookup (normalizing summary `header.competitions[0]`)
  const cache = caches.default;
  const cacheKey = new Request(
    `https://cache.opensports.internal/espn-summary-v1/${sport}/${league}/${eventId}`,
  );
  let summaryData: { header?: EspnScoreboardEvent } | null = null;
  const hit = await cache.match(cacheKey);
  if (hit) {
    try {
      summaryData = (await hit.json()) as { header?: EspnScoreboardEvent };
    } catch {
      summaryData = null;
    }
  }
  if (!summaryData) {
    try {
      const res = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/summary?event=${eventId}`,
        { headers: { "User-Agent": "OpenSports/0.1" }, redirect: "manual", signal: AbortSignal.timeout(7000) },
      );
      if (!res.ok) return null;
      summaryData = (await res.json()) as { header?: EspnScoreboardEvent };
      ctx.waitUntil(
        cache.put(
          cacheKey,
          new Response(JSON.stringify(summaryData), {
            headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=1800" },
          }),
        ),
      );
    } catch {
      return null;
    }
  }

  const header = summaryData?.header;
  if (!header || !Array.isArray(header.competitions) || header.competitions.length === 0) {
    return null;
  }
  const normalized: EspnScoreboardEvent = {
    id: eventId,
    name: header.name ?? header.shortName,
    date: header.date ?? header.competitions[0]?.date,
    status: header.status ?? header.competitions[0]?.status,
    competitions: header.competitions,
  };
  return mapEspnEventToMeta(origin, feed, normalized)?.meta ?? null;
}
