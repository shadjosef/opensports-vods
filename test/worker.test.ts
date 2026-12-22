import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHeroBannerPng, renderHubCoverPng, renderPosterPng, themeToPlateKey } from "../src/artwork";
import {
  buildNuvioCollectionExport,
  decodeUserConfig,
  defaultMetadataOnlyConfig,
  encodeUserConfig,
  sanitizeUpstreamBaseUrl,
} from "../src/config";
import { renderConfigureHtml } from "../src/configure";
import {
  buildReleaseSearchContext,
  getLeagueLogoCode,
  inferDomainAndThemeFromLeague,
  lookupEspnUfcEvent,
  lookupEuroleagueClubVisual,
  lookupTeamVisual,
  normalizeMetaHubUrl,
  resolveOfficialUfcArtwork,
  resolveSafeEspnImageUrl,
  type EspnUfcEvent,
} from "../src/espn";
import worker, {
  VERSION,
  buildCanonicalArtCacheUrl,
  buildManifest,
  verifyTokenConstantTime,
} from "../src/index";
import {
  clubMonogram,
  formatShortDate,
  isBoxing,
  isUfcOrMma,
  isWrestling,
  parseBasketballMatch,
  parseCombatEvent,
  parseFootballMatch,
  parseGridironMatch,
  parseMotorsportSession,
  splitMatchup,
} from "../src/parser";
import { decodePng } from "../src/pngCodec";
import {
  discoverUpstreamCatalogs,
  filterStreams,
  mergeAndEnrichUfcCandidates,
  parseMergedUfcIds,
} from "../src/upstream";

function makeMemoryCache() {
  const store = new Map<string, Response>();
  return {
    async match(req: Request | string) {
      const key = typeof req === "string" ? req : req.url;
      const hit = store.get(key);
      return hit ? hit.clone() : undefined;
    },
    async put(req: Request | string, res: Response) {
      const key = typeof req === "string" ? req : req.url;
      store.set(key, res.clone());
    },
    async delete(req: Request | string) {
      const key = typeof req === "string" ? req : req.url;
      return store.delete(key);
    },
  };
}

function makeExecCtx(): ExecutionContext {
  const promises: Promise<unknown>[] = [];
  return {
    waitUntil(p: Promise<unknown>) {
      promises.push(p);
    },
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Config security, SSRF validation & manifest-aware Nuvio exports", () => {
  it("blocks insecure schemes, custom ports, localhost, IPs, rebinding domains, and credentials", () => {
    expect(sanitizeUpstreamBaseUrl("http://example.com/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://example.com:8443/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://localhost/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://127.0.0.1/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://127.0.0.1.nip.io/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://169.254.169.254/latest/meta-data")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://192.168.1.10/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://[::1]/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://user:pass@example.com/manifest.json")).toBeUndefined();
    expect(sanitizeUpstreamBaseUrl("https://service.internal/manifest.json")).toBeUndefined();

    // Preserves query params while stripping /manifest.json
    expect(
      sanitizeUpstreamBaseUrl("https://addon.example.org/stremio/abc/manifest.json?lang=en"),
    ).toBe("https://addon.example.org/stremio/abc?lang=en");

    // Host allowlist enforcement
    expect(
      sanitizeUpstreamBaseUrl("https://evil.example.com/manifest.json", "workers.dev,elfhosted.com"),
    ).toBeUndefined();
    expect(
      sanitizeUpstreamBaseUrl("https://sub.workers.dev/x/manifest.json", "workers.dev,elfhosted.com"),
    ).toBe("https://sub.workers.dev/x");
  });

  it("explicitly rejects invalid supplied URLs and preserves intentionally empty catalog arrays", () => {
    const valid = encodeUserConfig({
      sportsReplayBase: "https://replay.example.org/stremio/tok",
      httpOnly: true,
      excludeWrestling: true,
      catalogs: [],
      name: "Minimal",
    });
    const decoded = decodeUserConfig(valid);
    expect(decoded).not.toBeNull();
    expect(decoded?.catalogs).toEqual([]);
    expect(decoded?.name).toBe("Minimal");

    // Invalid upstream URL inside payload must fail closed (null), not silently strip
    const badB64 = btoa(JSON.stringify({ sr: "http://127.0.0.1/manifest.json", c: ["football"] }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(decodeUserConfig(badB64)).toBeNull();
    expect(decodeUserConfig("not!valid!base64")).toBeNull();
    expect(decodeUserConfig("a".repeat(3000))).toBeNull();
  });

  it("ensures EVERY Nuvio Collection export folder references an advertised catalog in both modes", () => {
    const origin = "https://opensports.example.org";

    // Mode 1: Fixtures only
    const m1 = buildManifest("OpenSports", origin, defaultMetadataOnlyConfig());
    const c1 = buildNuvioCollectionExport(origin, m1);
    const m1Keys = new Set(m1.catalogs.map((c) => `${c.type}:${c.id}`));
    expect(c1[0].folders.length).toBeGreaterThan(0);
    for (const f of c1[0].folders) {
      expect(f.sources.length).toBeGreaterThan(0);
      for (const s of f.sources) {
        expect(s.addonId).toBe(m1.id);
        expect(m1Keys.has(`${s.type}:${s.catalogId}`)).toBe(true);
      }
    }

    // Mode 2: Replay subset (only football + ufc enabled)
    const m2 = buildManifest("OpenSports", origin, {
      sportsReplayBase: "https://replay.example.org/stremio/tok",
      httpOnly: true,
      excludeWrestling: true,
      catalogs: ["football", "ufc"],
    });
    const c2 = buildNuvioCollectionExport(origin, m2);
    const m2Keys = new Set(m2.catalogs.map((c) => `${c.type}:${c.id}`));
    expect(m2.id).not.toBe(m1.id);
    expect(c2[0].folders.map((f) => f.id)).toEqual(["os-pl", "os-football", "os-ufc"]);
    for (const f of c2[0].folders) {
      for (const s of f.sources) {
        expect(m2Keys.has(`${s.type}:${s.catalogId}`)).toBe(true);
      }
    }
  });
});

describe("Sports parsers — international fixtures, combat disambiguation & motorsport", () => {
  it("preserves international team names and strips Scottish Premiership cleanly", () => {
    const ptEs = parseFootballMatch("Portugal vs Spain Nations League", "2026-06-08");
    expect(ptEs.cleanTitle).toBe("Portugal vs Spain");
    expect(ptEs.league).toBe("INTERNATIONAL");

    const brAr = parseFootballMatch("Brazil vs Argentina World Cup", "2026-07-12");
    expect(brAr.cleanTitle).toBe("Brazil vs Argentina");
    expect(brAr.league).toBe("INTERNATIONAL");

    const sco = parseFootballMatch("Aberdeen vs Celtic Scotland Premiership Football download free", "2026-12-20");
    expect(sco.cleanTitle).toBe("Aberdeen vs Celtic");
    expect(sco.home).toBe("Aberdeen");
    expect(sco.away).toBe("Celtic");
    expect(sco.league).toBe("SCOTTISH PREM");

    const redStar = parseFootballMatch("Red Star Belgrade vs Inter Milan Champions League", "2026-11-04");
    expect(redStar.cleanTitle).toBe("Red Star Belgrade vs Inter Milan");
  });

  it("handles NFL Super Bowl, ambiguous UFC/boxing names, Main Card+Prelims, and invalid dates", () => {
    expect(parseGridironMatch("Super Bowl LXI Chiefs vs Eagles", "2027-02-14").league).toBe("NFL");
    expect(parseBasketballMatch("Perth Wildcats vs Sydney Kings", "2026-12-10").league).toBe("NBA");
    expect(parseBasketballMatch("New York Knicks vs Cleveland Cavaliers", "2026-12-21").league).toBe("NBA");

    const ncaa = parseBasketballMatch("16 UConn Huskies vs 10 Virginia Cavaliers", "2026-12-20");
    expect(ncaa.cleanTitle).toBe("UConn Huskies vs Virginia Cavaliers");
    expect(ncaa.league).toBe("NCAA BASKETBALL");

    // Wrestling filter must not drop MMA fighters like Rampage Jackson; reject video games / non-fight junk
    expect(isWrestling("WWE Wrestlepalooza 2026 NF iNT HEEL")).toBe(true);
    expect(isWrestling("UFC Rampage Jackson vs Rashad Evans")).toBe(false);
    expect(isUfcOrMma("UFC Rampage Jackson vs Rashad Evans")).toBe(true);
    expect(isUfcOrMma("UFC 4")).toBe(false);
    expect(isUfcOrMma("UFC 2026 Ultimate Undisputed Championship")).toBe(false);

    // Boxing filter must not grab UFC fighters, magazines, or music albums
    expect(isBoxing("UFC 312 Weili Zhang vs Tatiana Suarez")).toBe(false);
    expect(isBoxing("[ WebToolTip com ] Boxing News Vol 82 No 09, 2026")).toBe(false);
    expect(isBoxing("[Pop Rock, New Wave] Haircut One Hundred Boxing The Compass 2026")).toBe(false);
    expect(isBoxing("Boxing 2026 12 13 Tim Tszyu vs Erislandy Lara 1080p25")).toBe(true);
    expect(parseCombatEvent("UFC Fight Night Prochazka vs Stirling 21 11 2026", "ufc", "2026").isoDate).toBe("2026-11-21");

    // UFC Main Card and Prelims + no bogus year fabrication
    const fn270 = parseCombatEvent("UFC Fight Night 270 Main Card and Prelims", "ufc", "2026");
    expect(fn270.cardSegment).toBe("MAIN + PRELIMS");
    expect(fn270.cleanTitle).toBe("UFC Fight Night 270");
    expect(fn270.date).toBe(""); // year-only releaseInfo must not become a fake match date
    expect(fn270.eventNumber).toBe(5270);

    expect(formatShortDate("2026-99-01")).toBe("");
    expect(splitMatchup("Rumble at the Garden", false)).toEqual({});
    expect(splitMatchup("Lakers at Celtics", true)).toEqual({ home: "Lakers", away: "Celtics" });
  });

  it("parses motorsport sessions accurately without inventing 4K or breaking Part 1 titles", () => {
    expect(parseMotorsportSession("Sky F1", "Drivers Press Conference - Miami GP", "2026-12-01", 4).keep).toBe(false);
    expect(parseMotorsportSession("MotoGP", "Moto2 Sprint Race - Spain", "2026-11-28", 20).keep).toBe(false);

    const f1Hd = parseMotorsportSession("F1TV HD", "F1 2026 R23 Abu Dhabi Race - Part 1", "2026-12-07T10:00:00Z", 23);
    expect(f1Hd.keep).toBe(true);
    expect(f1Hd.gpName).toBe("Abu Dhabi GP");
    expect(f1Hd.isUhd).toBe(false);
    expect(f1Hd.cleanTitle).toBe("F1 Abu Dhabi GP — Race");

    const f14k = parseMotorsportSession("Sky F1 UHD", "F1 2026 R23 Abu Dhabi Race 2160p", "2026-12-07T10:00:00Z", 23);
    expect(f14k.isUhd).toBe(true);
    expect(f14k.cleanTitle).toBe("F1 Abu Dhabi GP — Race (4K)");
  });
});

describe("ESPN safety, disambiguated team lookup & canonical cache keys", () => {
  it("enforces case-normalized SSRF-safe logo codes and avoids false team matches", () => {
    expect(resolveSafeEspnImageUrl("S/363", 140)).toBe(
      "https://a.espncdn.com/combiner/i?img=%2Fi%2Fteamlogos%2Fsoccer%2F500%2F363.png&w=140&h=140",
    );
    expect(resolveSafeEspnImageUrl("https://evil.example/x.png", 140)).toBeNull();
    expect(resolveSafeEspnImageUrl("../etc/passwd", 140)).toBeNull();
    expect(getLeagueLogoCode("PREMIER LEAGUE")).toBe("ld/23");
    expect(inferDomainAndThemeFromLeague(undefined, undefined).domain).toBeNull();

    const mockIdx = {
      "manchester city": { logoCode: "s/382", color: "6cabdd", displayName: "Manchester City" },
      "north carolina": { logoCode: "ncaa/153", color: "7bafd4", displayName: "North Carolina" },
      deportivo: { logoCode: "s/90", color: "004e9e", displayName: "Deportivo" },
      "duke blue devils": { logoCode: "ncaa/150", color: "003087", displayName: "Duke Blue Devils" },
    };
    expect(lookupTeamVisual(mockIdx, "Deportivo La Coruna")?.logoCode).toBe("s/90");
    expect(lookupTeamVisual(mockIdx, "6 Duke Blue Devils")?.logoCode).toBe("ncaa/150");
    expect(lookupTeamVisual(mockIdx, "North Carolina State")).toBeNull();
    expect(lookupTeamVisual(mockIdx, "Manchester City W")).toBeNull();
    expect(clubMonogram("Manchester City")).toBe("MC");

    // Multi-sport Euroleague club crest allowlist (never false-matches separate basketball clubs)
    const euroSoccerIdx = {
      barcelona: { logoCode: "s/83", color: "990000", displayName: "Barcelona" },
      fenerbahce: { logoCode: "s/436", color: "ffff00", displayName: "Fenerbahce" },
      bologna: { logoCode: "s/107", color: "1a2f48", displayName: "Bologna" },
      "ac milan": { logoCode: "s/103", color: "fb090b", displayName: "AC Milan" },
    };
    expect(lookupEuroleagueClubVisual(euroSoccerIdx, "FC Barcelona")?.logoCode).toBe("s/83");
    expect(lookupEuroleagueClubVisual(euroSoccerIdx, "Fenerbahce Istanbul")?.logoCode).toBe("s/436");
    expect(lookupEuroleagueClubVisual(euroSoccerIdx, "Virtus Bologna")).toBeNull();
    expect(lookupEuroleagueClubVisual(euroSoccerIdx, "Olimpia Milan")).toBeNull();

    // UFC deduplication, ESPN calendar enrichment, bijective FN bracket interpolation, and merged ID safety
    const mockUfcCal: EspnUfcEvent[] = [
      { label: "UFC 323: Dvalishvili vs. Yan 2", isoDate: "2025-12-07", ppvNum: 323, isFightNight: false, fighterTokens: ["dvalishvili", "yan"] },
      { label: "UFC 325: Volkanovski vs. Lopes 2", isoDate: "2026-02-01", ppvNum: 325, isFightNight: false, fighterTokens: ["volkanovski", "lopes"] },
      { label: "UFC Fight Night: Strickland vs. Hernandez", isoDate: "2026-02-22", isFightNight: true, fighterTokens: ["strickland", "hernandez"] },
      { label: "UFC Fight Night: Moreno vs. Kavanagh", isoDate: "2026-03-01", isFightNight: true, fighterTokens: ["moreno", "kavanagh"] },
      { label: "UFC Fight Night: Emmett vs. Vallejos", isoDate: "2026-03-15", isFightNight: true, fighterTokens: ["emmett", "vallejos"] },
    ];
    expect(lookupEspnUfcEvent(mockUfcCal, "UFC Fight Night 269 Emmet vs Vallejos")?.label).toBe(
      "UFC Fight Night: Emmett vs. Vallejos",
    );
    const mergedUfc = mergeAndEnrichUfcCandidates(
      [
        { id: "mf1660154", type: "movie", name: "UFC 325" },
        { id: "mf1660163", type: "movie", name: "UFC 325 Volkanovski Vs Lopes 2 Full Event VO" },
        { id: "mf1660194", type: "movie", name: "UFC 325 Volkanovski vs Lopes 2 TRUEFRENCH" },
        { id: "mf1660489", type: "movie", name: "UFC 323" },
        { id: "mf1660192", type: "movie", name: "UFC Fight Night 267: Strickland vs. Hernandez" },
        { id: "mf1660187", type: "movie", name: "UFC Fight Night 268" },
        { id: "mf1660872", type: "movie", name: "UFC Fight Night 269 Emmet vs Vallejos" },
        { id: "mf1660871", type: "movie", name: "UFC Fight Night 269 Emmet vs Vallejos Prelims" },
      ],
      mockUfcCal,
    );
    expect(mergedUfc.map((e) => `${e.isoDate} | ${e.title}`)).toEqual([
      "2026-03-15 | UFC Fight Night: Emmett vs. Vallejos",
      "2026-03-01 | UFC Fight Night: Moreno vs. Kavanagh",
      "2026-02-22 | UFC Fight Night: Strickland vs. Hernandez",
      "2026-02-01 | UFC 325: Volkanovski vs. Lopes 2",
      "2025-12-07 | UFC 323: Dvalishvili vs. Yan 2",
    ]);
    expect(parseMergedUfcIds("os:ufc:mf1~../evil~tt38722005~mf2~mf3~mf4")).toEqual([
      "mf1",
      "tt38722005",
      "mf2",
      "mf3",
    ]);

    const ctx = buildReleaseSearchContext({
      competition: "PREMIER LEAGUE",
      sport: "soccer",
      title: "Chelsea vs Aston Villa",
      home: "Chelsea",
      away: "Aston Villa",
      dateIso: "2026-12-21",
    });
    expect(ctx.releaseQueries).toContain("Chelsea vs Aston Villa 2026-12-21");
  });

  it("canonicalizes artwork cache keys to drop arbitrary cache-busting params and clamp lengths", () => {
    const a = buildCanonicalArtCacheUrl(
      new URL(`https://example.org/api/v1/poster.png?home=Chelsea&away=Arsenal&r=1&date=${"x".repeat(5000)}`),
    );
    const b = buildCanonicalArtCacheUrl(
      new URL(`https://example.org/api/v1/poster.png?home=Chelsea&away=Arsenal&r=99999&date=${"x".repeat(50)}`),
    );
    expect(a).toBe(b);
    expect(a.length).toBeLessThan(200);
  });
});

describe("PNG rendering, stream filtering & Worker route integration", () => {
  it("renders valid PNGs with Barlow Condensed OFL font including Nordic glyphs and light-pill contrast", async () => {
    const posterBytes = await renderPosterPng({
      theme: "ucl",
      badge: "CHAMPIONS LEAGUE",
      topLine: "Bodø/Glimt",
      bottomLine: "Atlético Madrid",
      date: "21 DEC 2026",
      pill: "MATCHDAY",
      monogram1: "BG",
      monogram2: "ATM",
      clubColor1: "fde100", // bright yellow pill -> triggers dark text contrast
      clubColor2: "cb3524",
    });
    const decodedPoster = await decodePng(posterBytes);
    expect(decodedPoster?.width).toBe(320);
    expect(decodedPoster?.height).toBe(480);

    const decodedBanner = await decodePng(
      await renderHeroBannerPng({
        theme: "pl",
        badge: "PREMIER LEAGUE",
        topLine: "Chelsea",
        bottomLine: "Aston Villa",
        date: "21 DEC 2026",
      }),
    );
    expect(decodedBanner?.width).toBe(512);
    expect(decodedBanner?.height).toBe(288);

    const decodedHub = await decodePng(
      await renderHubCoverPng({
        theme: "f1",
        badge: "MOTORSPORT",
        title: "FORMULA 1",
        subtitle: "RACES & QUALIFYING",
      }),
    );
    expect(decodedHub?.width).toBe(512);
    expect(decodedHub?.height).toBe(288);

    // Cinema plate compositing from bundled logo-free static assets
    const plPlate = await decodePng(
      new Uint8Array(readFileSync(resolve(__dirname, "../public/plates/p_pl.png"))),
    );
    const heroPlate = await decodePng(
      new Uint8Array(readFileSync(resolve(__dirname, "../public/plates/l_sports_hero.png"))),
    );
    expect(plPlate).not.toBeNull();
    expect(heroPlate).not.toBeNull();
    expect(themeToPlateKey("pl")).toBe("pl");
    expect(themeToPlateKey("other")).toBe("sports_hero");
    expect(themeToPlateKey("ucl", "sports_hero")).toBe("sports_hero");

    const cinemaPoster = await decodePng(
      await renderPosterPng({
        theme: "pl",
        badge: "PREMIER LEAGUE",
        topLine: "Chelsea",
        bottomLine: "Aston Villa",
        date: "21 DEC 2026",
        monogram1: "CHE",
        monogram2: "AVL",
        clubColor1: "034694",
        clubColor2: "670e36",
        backdropPlate: plPlate,
      }),
    );
    const cinemaHub = await decodePng(
      await renderHubCoverPng({
        theme: "ucl",
        badge: "OPENSPORTS · HUB",
        title: "SPORTS HUB",
        subtitle: "FOOTBALL · UFC · F1 · NBA · NFL · NHL",
        backdropPlate: heroPlate,
      }),
    );
    expect(cinemaPoster?.width).toBe(320);
    expect(cinemaPoster?.height).toBe(480);
    expect(cinemaHub?.width).toBe(512);
    expect(cinemaHub?.height).toBe(288);

    // MetaHub URL normalization & strict allowlist validation
    expect(normalizeMetaHubUrl("https://live.metahub.space/poster/small/tt44121743/img", "poster")).toBe(
      "https://images.metahub.space/poster/medium/tt44121743/img",
    );
    expect(normalizeMetaHubUrl("https://live.metahub.space/background/medium/tt44121743/img", "background")).toBe(
      "https://images.metahub.space/background/medium/tt44121743/img",
    );
    expect(normalizeMetaHubUrl("https://evil.example/poster/small/tt44121743/img", "poster")).toBeUndefined();
  });

  it("resolves official UFC posters via Cinemeta while filtering COSM/Countdown entries and respecting budgets", async () => {
    const memCache = makeMemoryCache();
    vi.stubGlobal("caches", { default: memCache });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("v3-cinemeta.strem.io/catalog/movie/top/search=UFC%20330.json")) {
        return new Response(
          JSON.stringify({
            metas: [
              { id: "tt99999999", name: "UFC 330 Countdown" },
              { id: "tt44369464", name: "UFC 330 in COSM Shared Reality" },
              { id: "tt44121743", name: "UFC 330: Makhachev vs. Machado Garry" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://cinemeta-live.strem.io/meta/movie/tt44121743.json") {
        return new Response(
          JSON.stringify({
            meta: {
              poster: "https://live.metahub.space/poster/small/tt44121743/img",
              background: "https://live.metahub.space/background/medium/tt44121743/img",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    });

    const ctx = makeExecCtx();
    const budget = { remaining: 2 };
    const art = await resolveOfficialUfcArtwork("UFC 330: Makhachev vs. Machado Garry", undefined, ctx, budget);
    expect(art).toEqual({
      imdbId: "tt44121743",
      poster: "https://images.metahub.space/poster/medium/tt44121743/img",
      background: "https://images.metahub.space/background/medium/tt44121743/img",
    });
    expect(budget.remaining).toBe(0);

    // Zero remaining budget returns cleanly without making extra network calls
    const skipped = await resolveOfficialUfcArtwork("UFC 334: Gane vs. Hokit", undefined, ctx, budget);
    expect(skipped).toEqual({});
  });

  it("rejects infoHash, magnet links, and .torrent HTTPS URLs in httpOnly mode", () => {
    const filtered = filterStreams(
      [
        { name: "Direct CDN 🧲 ⚡", title: "Match 1080p", url: "https://cdn.example.net/match.mp4" },
        { name: "Torrent File", title: "Match", url: "https://tracker.example.net/match.torrent" },
        { name: "P2P", title: "Match", infoHash: "abcdef1234567890" },
        { name: "Magnet", title: "Match", url: "magnet:?xt=urn:btih:1234" },
      ],
      true,
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe("Direct CDN ⚡");
  });

  it("enforces Mode 1 manifest scoping, route error handling, dynamic discovery, and private stream headers", async () => {
    const memCache = makeMemoryCache();
    vi.stubGlobal("caches", { default: memCache });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/manifest.json")) {
        return new Response(
          JSON.stringify({
            id: "custom.aio",
            version: "1.0.0",
            name: "Custom AIO",
            types: ["movie", "series"],
            resources: ["catalog", "meta", "stream"],
            catalogs: [
              { type: "movie", id: "mf99999.fighting", name: "Fighting", extra: [{ name: "genre", options: ["UFC"] }] },
              { type: "series", id: "f4k9999.formulio-series", name: "Formulio Series" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/stream/")) {
        return new Response(
          JSON.stringify({ streams: [{ name: "Provider", url: "https://cdn.example.net/live.mp4" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ events: [] }), { status: 200 });
    });

    const ctx = makeExecCtx();
    const defaultEnv = { ADDON_NAME: "OpenSports", CATALOG_CACHE_TTL_SECONDS: "600", ALLOW_MULTI_TENANT: "false" } as unknown as Env;

    // 1. Mode 1 manifest scopes strictly to espn: and omits stream resource
    const mRes = await worker.fetch(new Request("https://os.example.org/manifest.json"), defaultEnv, ctx);
    expect(mRes.status).toBe(200);
    const mJson = (await mRes.json()) as { id: string; version: string; idPrefixes: string[]; resources: Array<{ name: string }> };
    expect(mJson.version).toBe(VERSION);
    expect(mJson.id).toBe("org.opensports.fixtures");
    expect(mJson.idPrefixes).toEqual(["espn:"]);
    expect(mJson.resources.some((r) => r.name === "stream")).toBe(false);

    // 2. Malformed percent-encoding returns 400 (never 500)
    const badRes = await worker.fetch(new Request("https://os.example.org/catalog/movie/%E0%A4%A.json"), defaultEnv, ctx);
    expect(badRes.status).toBe(400);

    // 3. HEAD returns 405 without executing heavy renders
    const headRes = await worker.fetch(new Request("https://os.example.org/api/v1/poster.png", { method: "HEAD" }), defaultEnv, ctx);
    expect(headRes.status).toBe(405);

    // 4. Unknown ESPN genre makes ZERO outbound network fetches
    fetchSpy.mockClear();
    const unkRes = await worker.fetch(
      new Request("https://os.example.org/catalog/movie/os.espn.events/genre=NonExistentLeague.json"),
      defaultEnv,
      ctx,
    );
    expect(unkRes.status).toBe(200);
    expect(await unkRes.json()).toEqual({ metas: [] });
    expect(fetchSpy).not.toHaveBeenCalled();

    // 5. Multi-tenant /c/ route is disabled by default (403)
    const cfgB64 = encodeUserConfig({
      sportsReplayBase: "https://replay.example.org/tok",
      httpOnly: true,
      excludeWrestling: true,
      catalogs: ["football"],
    });
    const blockedRes = await worker.fetch(new Request(`https://os.example.org/c/${cfgB64}/manifest.json`), defaultEnv, ctx);
    expect(blockedRes.status).toBe(403);

    // 6. When explicitly enabled, stream responses strictly return `private, no-store`
    const mtEnv = { ...defaultEnv, ALLOW_MULTI_TENANT: "true" } as unknown as Env;
    const streamRes = await worker.fetch(
      new Request(`https://os.example.org/c/${cfgB64}/stream/movie/sports-replay%3A123.json`),
      mtEnv,
      ctx,
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("Cache-Control")).toBe("private, no-store");

    // 7. Dynamic upstream discovery resolves arbitrary AIOStreams prefixes without hardcoding
    const discovered = await discoverUpstreamCatalogs("https://aio.example.org/stremio/abc", ctx);
    expect(discovered.fightingCatalogId).toBe("mf99999.fighting");
    expect(discovered.fightingHasUfcGenre).toBe(true);
    expect(discovered.formulioSeriesCatalogId).toBe("f4k9999.formulio-series");

    // 8. Configure UI & token verification
    const html = renderConfigureHtml("https://os.example.org", "OpenSports", false, buildManifest("OpenSports", "https://os.example.org", defaultMetadataOnlyConfig()));
    expect(html).toContain("Copy Manifest URL");
    expect(await verifyTokenConstantTime("secret-abc", "secret-abc")).toBe(true);
    expect(await verifyTokenConstantTime("secret-abc", "secret-abd")).toBe(false);
  });
});
