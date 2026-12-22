export interface StremioExtra {
  name: string;
  isRequired?: boolean;
  options?: string[];
  optionsLimit?: number;
}

export interface StremioCatalog {
  type: string;
  id: string;
  name: string;
  extra?: StremioExtra[];
}

export interface StremioResource {
  name: string;
  types?: string[];
  idPrefixes?: string[];
}

export interface StremioManifest {
  id: string;
  version: string;
  name: string;
  description: string;
  logo?: string;
  types: string[];
  catalogs: StremioCatalog[];
  resources: (string | StremioResource)[];
  idPrefixes?: string[];
  behaviorHints?: Record<string, boolean>;
}

export interface StremioVideo {
  id: string;
  title: string;
  released?: string;
  season?: number;
  episode?: number;
  thumbnail?: string;
  overview?: string;
}

/**
 * Experimental, project-specific search metadata attached to custom-ID sports events.
 * Not an upstream Stremio or AIOStreams standard; provided as a sample structure for
 * discussions such as Viren070/AIOStreams#1239.
 */
export interface ExperimentalSportsSearchContext {
  competition: string;
  sport: string;
  dateIso?: string;
  participants: string[];
  releaseQueries: string[];
}

export interface StremioMeta {
  id: string;
  type: string;
  name: string;
  poster?: string;
  posterShape?: "poster" | "landscape" | "square";
  background?: string;
  description?: string;
  releaseInfo?: string;
  released?: string;
  genres?: string[];
  videos?: StremioVideo[];
  behaviorHints?: Record<string, unknown>;
  sportsSearchContext?: ExperimentalSportsSearchContext;
}

export interface StremioStream {
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  infoHash?: string;
  fileIdx?: number;
  behaviorHints?: Record<string, unknown>;
}

export type PosterTheme =
  | "pl"
  | "ucl"
  | "laliga"
  | "seriea"
  | "bundesliga"
  | "ligue1"
  | "cup"
  | "football"
  | "club"
  | "ufc"
  | "boxing"
  | "f1"
  | "motogp"
  | "nba"
  | "nfl"
  | "nhl"
  | "tennis"
  | "other";

export interface ParsedMatch {
  cleanTitle: string;
  home?: string;
  away?: string;
  league: string;
  theme: PosterTheme;
  date: string;
  isoDate?: string;
  cardSegment?: "MAIN + PRELIMS" | "EARLY PRELIMS" | "PRELIMS" | "MAIN CARD";
  eventNumber?: number;
  ppvNumber?: number;
  fightNightNumber?: number;
  isFrench?: boolean;
  isRussian?: boolean;
  description: string;
  priority: number;
}
