import type { ParsedMatch, PosterTheme } from "./types";

// Promotion-scoped wrestling filter (avoids false positives on MMA fighters like "Rampage" Jackson)
const WRESTLING_RE =
  /\b(wwe|aew|nxt|tna\s+wrestling|tna\s+impact|monday\s+night\s+raw|friday\s+night\s+smackdown|wwe\s+raw|smackdown|wrestlemania|wrestlepalooza|wrestlepaloosa|wrestledream|summerslam|royal\s+rumble|survivor\s+series|halloween\s+havoc|elimination\s+chamber|money\s+in\s+the\s+bank|aew\s+collision|aew\s+dynamite|aew\s+rampage|njpw|roh\s+final|ple\s+espn)\b/i;

const UFC_MMA_RE =
  /\b(ufc|mma|bellator|pfl|one\s+championship|one\s+friday|cage\s+warriors|ksw|rizin|fight\s+night|contender\s+series|road\s+to\s+ufc|dwcs)\b/i;

// Explicit boxing terms and promotions only — excludes generic fighter surnames shared with MMA
const BOXING_RE =
  /\b(boxing|boxe|matchroom|queensberry|top\s+rank|dazn\s+boxing|pbc\s+boxing|golden\s+boy|fury\s+vs|joshua\s+vs|bivol|usyk|canelo|tszyu|crawford\s+vs|inoue|haney\s+vs|benavidez|dubois\s+vs|beterbiev|opetaia)\b/i;

interface LeagueRule {
  re: RegExp;
  label: string;
  theme: PosterTheme;
  priority: number;
}

// Ordered so explicit international competitions match BEFORE domestic country labels
const FOOTBALL_LEAGUES: LeagueRule[] = [
  { re: /\b(fifa\s+world\s+cup|world\s+cup|uefa\s+nations\s+league|nations\s+league|uefa\s+euro\s+20\d{2}|euro\s+20\d{2}|copa\s+america|afcon)\b/i, label: "INTERNATIONAL", theme: "ucl", priority: 95 },
  { re: /\b(english\s+premier\s+league|premier\s+league|epl)\b/i, label: "PREMIER LEAGUE", theme: "pl", priority: 100 },
  { re: /\b(uefa\s+champions\s+league|champions\s+league|ucl)\b/i, label: "CHAMPIONS LEAGUE", theme: "ucl", priority: 98 },
  { re: /\b(uefa\s+europa\s+league|europa\s+league|uel)\b/i, label: "EUROPA LEAGUE", theme: "ucl", priority: 90 },
  { re: /\b(uefa\s+conference\s+league|conference\s+league|uecl)\b/i, label: "CONFERENCE LEAGUE", theme: "ucl", priority: 84 },
  { re: /\b(spain\s+la\s+liga|la\s+liga|laliga)\b/i, label: "LA LIGA", theme: "laliga", priority: 92 },
  { re: /\b(italy\s+serie\s+a|serie\s+a)\b/i, label: "SERIE A", theme: "seriea", priority: 89 },
  { re: /\b(germany\s+bundesliga|bundesliga)\b/i, label: "BUNDESLIGA", theme: "bundesliga", priority: 88 },
  { re: /\b(france\s+ligue\s+1|ligue\s+1)\b/i, label: "LIGUE 1", theme: "ligue1", priority: 85 },
  { re: /\b(english\s+fa\s+cup|fa\s+cup)\b/i, label: "FA CUP", theme: "cup", priority: 91 },
  { re: /\b(english\s+league\s+cup|carabao\s+cup|efl\s+cup)\b/i, label: "EFL CUP", theme: "cup", priority: 87 },
  { re: /\b(spain\s+copa\s+del\s+rey|copa\s+del\s+rey)\b/i, label: "COPA DEL REY", theme: "cup", priority: 86 },
  { re: /\b(coppa\s+italia|dfb[\s-]pokal|coupe\s+de\s+france)\b/i, label: "DOMESTIC CUP", theme: "cup", priority: 82 },
  { re: /\b(english\s+championship|efl\s+championship)\b/i, label: "CHAMPIONSHIP", theme: "football", priority: 78 },
  { re: /\b(netherlands\s+eredivisie|eredivisie)\b/i, label: "EREDIVISIE", theme: "football", priority: 75 },
  { re: /\b(portugal\s+primeira\s+liga|primeira\s+liga|liga\s+portugal)\b/i, label: "LIGA PORTUGAL", theme: "football", priority: 75 },
  { re: /\b(turkey\s+s[uü]per\s+lig|s[uü]per\s+lig)\b/i, label: "SUPER LIG", theme: "football", priority: 74 },
  { re: /\b(scotland\s+premiership|scottish\s+premiership)\b/i, label: "SCOTTISH PREM", theme: "football", priority: 72 },
  { re: /\b(mls|major\s+league\s+soccer)\b/i, label: "MLS", theme: "football", priority: 70 },
];

export const TOP_FOOTBALL_CLUBS: string[] = [
  "Arsenal",
  "Liverpool",
  "Manchester City",
  "Manchester United",
  "Chelsea",
  "Tottenham Hotspur",
  "Newcastle United",
  "Aston Villa",
  "Real Madrid",
  "Barcelona",
  "Atletico Madrid",
  "Bayern Munich",
  "Bayern Munchen",
  "Borussia Dortmund",
  "Bayer Leverkusen",
  "Paris Saint-Germain",
  "PSG",
  "Inter Milan",
  "Internazionale",
  "AC Milan",
  "Juventus",
  "Napoli",
  "AS Roma",
  "Roma",
  "Ajax",
  "Benfica",
  "FC Porto",
  "Porto",
  "Sporting CP",
  "Galatasaray",
  "Fenerbahce",
  "Besiktas",
];

export function isWrestling(text: string): boolean {
  return WRESTLING_RE.test(text);
}

export function isUfcOrMma(text: string): boolean {
  if (isWrestling(text)) return false;
  if (/\b(ea\s+sports\s+ufc|ultimate\s+undisputed\s+championship)\b/i.test(text)) return false;
  if (/^\s*ufc\s+\d{1,2}\s*$/i.test(text)) return false;
  return UFC_MMA_RE.test(text);
}

export function isBoxing(text: string): boolean {
  if (isWrestling(text)) return false;
  if (/\b(ufc|mma|pfl|bellator)\b/i.test(text)) return false;
  if (/\b(boxing\s+news\s+vol|webtooltip|pop\s+rock|new\s+wave|beyblade)\b/i.test(text)) return false;
  if (/[\u3040-\u9fff]/.test(text) && !/\bvs\.?\b/i.test(text)) return false;
  return BOXING_RE.test(text);
}

export function cleanRawNoise(raw: string): string {
  return raw
    .replace(/\bfootball\s+download\s+free\b/gi, "")
    .replace(/\bdownload\s+free\b/gi, "")
    .replace(/\bfree\s+download\b/gi, "")
    .replace(
      /\b(2160p|1080[pрi]\d*(?:ppv)?|720[pрi]\d*|480p|uhd|fhd|hlg|web[-\s]?dl|webrip|hdtv|iptv|netflix|h264|x264|h265|x265|hevc|60fps|50fps|30fps|25fps|aac\d*|nf\s+hfr|nf\s+int\s+napl|int\s+heel|heel|tjet|sathack|matchtv|1tv|yt\s+tj|notag|nva|jff|darksport|megusta|pootled|fight\s+bb|fp|мосгортранс|матч)\b/gi,
      "",
    )
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-:|–]+|[\s\-:|–]+$/g, "")
    .trim();
}

export function splitMatchup(
  text: string,
  allowAtSeparator = false,
): { home?: string; away?: string } {
  const re = allowAtSeparator
    ? /^(.+?)\s+(?:vs\.?|v\.?|at|@)\s+(.+)$/i
    : /^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+)$/i;
  const m = text.match(re);
  if (!m) return {};
  const home = m[1].trim();
  const away = m[2].trim();
  if (home.length >= 2 && away.length >= 2 && home.length <= 42 && away.length <= 42) {
    return { home, away };
  }
  return {};
}

export function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "";
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${day} ${months[month - 1]} ${year}`;
}

export function parseFootballMatch(rawName: string, releaseInfo?: string): ParsedMatch {
  let league = "FOOTBALL";
  let theme: PosterTheme = "football";
  let priority = 60;

  let working = cleanRawNoise(rawName);
  let matchedLeague = false;
  for (const rule of FOOTBALL_LEAGUES) {
    if (rule.re.test(working)) {
      league = rule.label;
      theme = rule.theme;
      priority = rule.priority;
      working = working.replace(rule.re, "").trim();
      matchedLeague = true;
      break;
    }
  }

  // Strip trailing standalone "football"/"soccer" suffix, and ONLY strip a trailing country
  // suffix when it follows a two-team domestic matchup (never stripping "Brazil vs Argentina").
  working = working.replace(/\b(football|soccer)\s*$/i, "").trim();
  if (matchedLeague && league !== "INTERNATIONAL") {
    const tentative = splitMatchup(working, false);
    if (tentative.home && tentative.away) {
      const cleanedAway = tentative.away
        .replace(
          /\s+\b(england|spain|italy|germany|france|netherlands|portugal|turkey|scotland|belgium|greece|austria|switzerland)\s*$/i,
          "",
        )
        .trim();
      if (cleanedAway.length >= 2) {
        working = `${tentative.home} vs ${cleanedAway}`;
      }
    }
  }
  working = working.replace(/\s{2,}/g, " ").replace(/^[\s\-:|]+|[\s\-:|]+$/g, "").trim();

  const { home, away } = splitMatchup(working, false);
  const cleanTitle = home && away ? `${home} vs ${away}` : working || rawName;
  const isoDate = releaseInfo?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  const date = formatShortDate(isoDate);
  const description = `${league}${date ? ` · ${date}` : ""} — Full Match Replay.`;

  return { cleanTitle, home, away, league, theme, date, isoDate, description, priority };
}

function stripLeadingRank(name?: string): string | undefined {
  if (!name) return undefined;
  const cleaned = name.replace(/^#?\d{1,2}\s+/, "").trim();
  return cleaned.length >= 2 ? cleaned : name;
}

export function parseBasketballMatch(rawName: string, releaseInfo?: string): ParsedMatch {
  let working = cleanRawNoise(rawName);
  let league = "NBA";
  let priority = 85;
  if (/\beuroleague\b/i.test(working)) {
    league = "EUROLEAGUE";
    priority = 80;
    working = working.replace(/\beuroleague\b/gi, "").trim();
  } else if (
    /\b(ncaa|tar\s+heels|blue\s+devils|wolfpack|hoosiers|jayhawks|crimson\s+tide|fighting\s+irish|fighting\s+illini|buckeyes|wolverines|spartans|longhorns|bruins|gators|trojans|grambling\s+tigers|bluejays|aggies|red\s+raiders|nittany\s+lions|golden\s+hurricane|volunteers|seminoles|razorbacks|uconn\s+huskies|villanova\s+wildcats|virginia\s+cavaliers|missouri\s+tigers|memphis\s+tigers|miami\s+hurricanes)\b/i.test(
      working,
    )
  ) {
    league = "NCAA BASKETBALL";
    priority = 70;
  } else if (/\bwnba\b/i.test(working)) {
    league = "WNBA";
    priority = 72;
  }

  const rawMatchup = splitMatchup(working, true);
  const home = stripLeadingRank(rawMatchup.home);
  const away = stripLeadingRank(rawMatchup.away);
  const cleanTitle = home && away ? `${home} vs ${away}` : stripLeadingRank(working) ?? working;
  const isoDate = releaseInfo?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  const date = formatShortDate(isoDate);
  return {
    cleanTitle,
    home,
    away,
    league,
    theme: "nba",
    date,
    isoDate,
    description: `${league}${date ? ` · ${date}` : ""} — Full Game Replay.`,
    priority,
  };
}

export function parseGridironMatch(rawName: string, releaseInfo?: string): ParsedMatch {
  const working = cleanRawNoise(rawName);
  const isSuperBowl = /\bsuper\s+bowl\b/i.test(working);
  const isCollege =
    !isSuperBowl &&
    /\b(ncaa|college\s+football|rose\s+bowl|sugar\s+bowl|orange\s+bowl|cotton\s+bowl|fiesta\s+bowl|peach\s+bowl|golden\s+hurricane|mean\s+green|crimson\s+tide|fighting\s+irish|buckeyes|wolverines|longhorns|tar\s+heels)\b/i.test(
      working,
    );
  const league = isCollege ? "NCAA FOOTBALL" : "NFL";
  const rawMatchup = splitMatchup(working, true);
  const home = stripLeadingRank(rawMatchup.home);
  const away = stripLeadingRank(rawMatchup.away);
  const cleanTitle = home && away ? `${home} vs ${away}` : stripLeadingRank(working) ?? working;
  const isoDate = releaseInfo?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  const date = formatShortDate(isoDate);
  return {
    cleanTitle,
    home,
    away,
    league,
    theme: "nfl",
    date,
    isoDate,
    description: `${league}${date ? ` · ${date}` : ""} — Full Game Replay.`,
    priority: isCollege ? 70 : 90,
  };
}

export function parseHockeyMatch(rawName: string, releaseInfo?: string): ParsedMatch {
  const working = cleanRawNoise(rawName);
  const { home, away } = splitMatchup(working, true);
  const cleanTitle = home && away ? `${home} vs ${away}` : working;
  const isoDate = releaseInfo?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  const date = formatShortDate(isoDate);
  return {
    cleanTitle,
    home,
    away,
    league: "NHL",
    theme: "nhl",
    date,
    isoDate,
    description: `NHL${date ? ` · ${date}` : ""} — Full Game Replay.`,
    priority: 85,
  };
}

export function parseCombatEvent(rawName: string, sport: "ufc" | "boxing", releaseInfo?: string): ParsedMatch {
  const isFrench = /\b(truefrench|french|vff|vfq|vostfr)\b/i.test(rawName);
  const isRussianOnly =
    (/\b(ru|rus|russian|матч|мосгортранс)\b/i.test(rawName) || /[\u0400-\u04ff]/.test(rawName)) &&
    !/\b(en|eng|english)\b/i.test(rawName);

  let cardSegment: ParsedMatch["cardSegment"];
  if (/\b(main\s+(?:card\s+)?(?:(?:and|&|\+)\s+)?prelims|prelims\s+(?:(?:and|&|\+)\s+)?main)\b/i.test(rawName)) {
    cardSegment = "MAIN + PRELIMS";
  } else if (/\bearly\s+prelims\b/i.test(rawName)) {
    cardSegment = "EARLY PRELIMS";
  } else if (/\bprelims\b/i.test(rawName)) {
    cardSegment = "PRELIMS";
  } else if (/\bmain\s+card\b/i.test(rawName)) {
    cardSegment = "MAIN CARD";
  }

  // Extract explicit YYYY-MM-DD OR DD-MM-YYYY date from title or releaseInfo
  const ymdMatch = rawName.match(/\b(20\d{2})[\s.-](0[1-9]|1[0-2])[\s.-](0[1-9]|[12]\d|3[01])\b/);
  const dmyMatch = !ymdMatch
    ? rawName.match(/\b(0[1-9]|[12]\d|3[01])[\s.-](0[1-9]|1[0-2])[\s.-](20\d{2})\b/)
    : null;
  const isoDate = ymdMatch
    ? `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`
    : dmyMatch
      ? `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`
      : releaseInfo?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];

  let working = cleanRawNoise(rawName)
    .replace(/\b(truefrench|french|vff|vfq|multi|vostfr|ru\s+en|ru|rus|en)\b/gi, "")
    .replace(/\b20\d{2}[\s.-]\d{2}[\s.-]\d{2}\b/g, "")
    .replace(/\b\d{2}[\s.-]\d{2}[\s.-]20\d{2}\b/g, "")
    .replace(/\b(main\s+(?:card\s+)?(?:(?:and|&|\+)\s+)?prelims|prelims\s+(?:(?:and|&|\+)\s+)?main)\b/gi, "")
    .replace(/\bprelims\s+and\b/gi, "")
    .replace(/\bearly\s+prelims\b/gi, "")
    .replace(/\bprelims\b/gi, "")
    .replace(/\bmain\s+card\b/gi, "")
    .replace(/\bmain\b/gi, "")
    .replace(/\bfull\s+(?:card|event)\b/gi, "")
    .replace(/\b(?:ppv|vo)\b/gi, "")
    .replace(/\b2\s+0\b/g, "")
    .replace(/^mma\s+(?=ufc\b)/i, "")
    .replace(/^boxing\s+(?:20\d{2}\s+)?/i, "")
    .replace(/\s+20\d{2}\s*$/g, "")
    .replace(/([a-z]{3,})vs\b/gi, "$1 vs")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-:|–]+|[\s\-:|–]+$/g, "")
    .trim();

  // Extract numbered UFC event rank for grouping & fallback sorting
  let eventNumber: number | undefined;
  const fnMatch = working.match(/\bufc\s+fight\s+night\s+(\d{2,4})\b/i);
  const ppvMatch = !fnMatch ? working.match(/\bufc\s+(\d{2,4})\b/i) : null;
  const ppvNumber = ppvMatch ? Number(ppvMatch[1]) : undefined;
  const fightNightNumber = fnMatch ? Number(fnMatch[1]) : undefined;
  if (ppvNumber !== undefined) eventNumber = 10_000 + ppvNumber;
  else if (fightNightNumber !== undefined) eventNumber = 5_000 + fightNightNumber;

  working = working
    .replace(/\b([A-Za-z])([A-Za-z']*)\b/g, (_m, a: string, b: string) => {
      const w = (a + b).toLowerCase();
      if (w === "vs" || w === "v" || w === "to" || w === "of" || w === "the") return w;
      if (w === "ufc") return "UFC";
      if (w === "mma") return "MMA";
      if (w === "pfl") return "PFL";
      if (w === "bjj") return "BJJ";
      return a.toUpperCase() + b.toLowerCase();
    })
    .replace(/\bO\s+Malley\b/gi, "O'Malley");

  const suffix = [
    cardSegment === "PRELIMS" ? "(Prelims)" : cardSegment === "EARLY PRELIMS" ? "(Early Prelims)" : null,
    isFrench ? "(FR)" : isRussianOnly ? "(RU)" : null,
  ]
    .filter(Boolean)
    .join(" ");
  const cleanTitle = suffix ? `${working} ${suffix}`.trim() : working;
  const matchup = splitMatchup(
    working.replace(/^UFC\s+(?:Fight\s+Night\s*\d*|Road\s+to\s+UFC\s*\d*|BJJ\s*\d*|\d+)\s*[:\-]?\s*/i, ""),
    false,
  );
  const date = formatShortDate(isoDate);
  const league = sport === "ufc" ? (/\bufc\b/i.test(working) ? "UFC" : "MMA") : "BOXING";
  return {
    cleanTitle: cleanTitle || rawName,
    home: matchup.home,
    away: matchup.away,
    league,
    theme: sport,
    date,
    isoDate,
    cardSegment,
    eventNumber,
    ppvNumber,
    fightNightNumber,
    isFrench,
    isRussian: isRussianOnly,
    description: `${league}${date ? ` · ${date}` : ""} — Full Event Replay.`,
    priority: isFrench || isRussianOnly ? 40 : 90,
  };
}

export function parseMotorsportSession(
  seriesName: string,
  videoTitle: string,
  released?: string,
  season?: number,
): {
  keep: boolean;
  sport: "f1" | "motogp";
  gpName: string;
  session: string;
  cleanTitle: string;
  date: string;
  isoDate?: string;
  isUhd: boolean;
  sessionPriority: number;
} {
  const sport: "f1" | "motogp" = /motogp/i.test(seriesName) || /motogp|moto2|moto3/i.test(videoTitle) ? "motogp" : "f1";
  const lower = videoTitle.toLowerCase();
  const isUhd = /\b(2160p|4k|uhd)\b/i.test(`${seriesName} ${videoTitle}`);

  let session = "";
  let sessionPriority = 0;
  if (/\bsprint\s+qualifying\b|\bsprint\s+shootout\b/i.test(lower) && !/moto2|moto3/i.test(lower)) {
    session = "SPRINT QUALI";
    sessionPriority = 65;
  } else if (/\bsprint(\s+race)?\b/i.test(lower) && !/press|notebook|preview|post|moto2|moto3/i.test(lower)) {
    session = "SPRINT";
    sessionPriority = 80;
  } else if (/\bqualifying\b/i.test(lower) && !/notebook|teds|post|pre|show|press|moto2|moto3/i.test(lower)) {
    session = "QUALIFYING";
    sessionPriority = 85;
  } else if (/\brace\b/i.test(lower) && !/post[\s-]?race|pre[\s-]?race|notebook|teds|press|moto2|moto3|build|highlights/i.test(lower)) {
    session = "RACE";
    sessionPriority = 100;
  }

  if (!session) {
    return { keep: false, sport, gpName: "", session: "", cleanTitle: "", date: "", isUhd, sessionPriority: 0 };
  }

  const dashParts = videoTitle.split(" - ").map((s) => s.trim()).filter(Boolean);
  const candidate =
    dashParts.length > 1 && !/^part\s*\d+$/i.test(dashParts[dashParts.length - 1])
      ? dashParts[dashParts.length - 1]
      : dashParts[0] || videoTitle;

  let gpName = candidate
    .replace(/\b(Grand\s+Prix|Race|Qualifying|Sprint\s+Race|Sprint\s+Qualifying|Sprint|MotoGP|F1|Sky\s+Sports|UHD|2160p|1080p|4K|Part\s*\d+|R\d+|20\d{2})\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-:]+|[\s\-:]+$/g, "")
    .trim();

  if (!gpName || gpName.length < 3) {
    const rMatch = videoTitle.match(/R\d+\s+([A-Za-z\s]+?)\s+(?:Race|Qualifying|Sprint)/i);
    gpName = rMatch ? rMatch[1].trim() : `Round ${season ?? ""}`.trim();
  }

  const gpLabel = /grand\s+prix/i.test(gpName) ? gpName : `${gpName} GP`;
  const prefix = sport === "motogp" ? "MotoGP" : "F1";
  const sessionLabel =
    session === "RACE"
      ? "Race"
      : session === "QUALIFYING"
        ? "Qualifying"
        : session === "SPRINT"
          ? "Sprint"
          : "Sprint Quali";
  const cleanTitle = `${prefix} ${gpLabel} — ${sessionLabel}${isUhd ? " (4K)" : ""}`;
  const isoDate = released?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  const date = formatShortDate(isoDate);

  return { keep: true, sport, gpName: gpLabel, session, cleanTitle, date, isoDate, isUhd, sessionPriority };
}

export function clubMonogram(name: string): string {
  const cleaned = name
    .replace(/\b(FC|CF|AC|AS|SC|SV|VfB|VfL|RB|SS|SSC|UD|CD|RC|RCD|Real|Club|Athletic|Atletico|Sporting|Olympique|Deportivo|AFC|SK|FK|IF|BK)\b/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const words = (cleaned || name).split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0] + (words[2]?.[0] ?? "")).toUpperCase().slice(0, 3);
  }
  return (words[0] || name).slice(0, 3).toUpperCase();
}
