# OpenSports (`v0.2.0`)

A self-hosted Cloudflare Worker providing:
1. A **pure-TypeScript cinematic PNG match poster, 16:9 hero banner & hub cover compositor** (zero WASM, backed by Node `zlib` + SIL OFL 1.1 `Barlow Condensed Bold` + 12 bundled logo-free architectural stadium/arena backdrop plates via Cloudflare Workers Static Assets, with live dual-club atmospheric lighting wash and optional team-crest compositing).
2. A **Stremio / Nuvio sports fixture metadata addon** (`espn:<sport>:<league>:<eventId>`) covering Premier League, Champions League, La Liga, Serie A, Bundesliga, Ligue 1, UFC, Formula 1, NBA, NFL, and NHL.
3. **Opt-in, experimental self-hosted replay adapters** (disabled by default) for personal deployments wrapping your own upstream Sports Replay, MediaFusion, or Formulio manifests — including 3-year ESPN UFC calendar enrichment, Cinemeta/MetaHub official UFC PPV poster & 16:9 backdrop resolution (with automatic IMDb `tt*` ID enrichment and seamless Octagon plate fallback), multi-ID stream merging (`os:ufc:`), unfiltered fighting pagination, NCAA AP-rank cleanup, allowlisted multi-sport Euroleague club crests, in-isolate + edge caching, and HTTPS-only stream filtering.

> **Important Limitations (`v0.2.0`):**
> - **Metadata-only mode serves zero streams.** Clicking an `espn:*` fixture in Stremio or Nuvio will show *"No streams were found"* unless an upstream stream resolver supports custom sports event IDs (see [Viren070/AIOStreams#1239](https://github.com/Viren070/AIOStreams/issues/1239)).
> - **Designed for private self-hosting**, not a shared public multi-tenant service. Cloudflare's Free plan caps Workers at 100,000 requests/day, 10 ms CPU/request, and 50 subrequests/invocation, and cache retention is per-datacenter (in-isolate TTL caching helps warm isolates on `*.workers.dev`).
> - **Third-party data & logos:** ESPN's public endpoints are undocumented and governed by ESPN / Disney Terms of Use. Team logos, league marks, and official event posters belong to their respective rights holders. See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

## Rendered PNG Samples

Generated locally via `npm run bench` (bundled logo-free architectural stadium plates + monogram mode — works with zero external image requests):

| Matchup Poster (`320×480`) | Nordic Contrast (`320×480`) | Combat Event (`320×480`) |
| --- | --- | --- |
| ![Matchup Poster](docs/samples/poster_matchup.png) | ![Nordic Poster](docs/samples/poster_nordic.png) | ![Combat Poster](docs/samples/poster_combat.png) |

| 16:9 Hero Banner (`512×288`) | 16:9 Collection Hub Cover (`512×288`) |
| --- | --- |
| ![16:9 Banner](docs/samples/banner_16x9.png) | ![Hub Cover](docs/samples/hub_cover.png) |

---

## Quick Start (Self-Hosted)

```bash
git clone https://github.com/shadjosef/opensports-vods.git
cd opensports-vods
npm install
npm run typecheck
npm test
npm run dev
```

### Deploy Your Own Private Worker

```bash
npx wrangler login
npm run deploy
```

- **Default fixture metadata manifest:** `https://<your-worker>/manifest.json`
- **Configure & Nuvio Collection export UI:** `https://<your-worker>/configure`
- **Manifest-matched Nuvio Collection JSON:** `https://<your-worker>/api/v1/nuvio-collection.json`

### Optional Private Replay Adapter Mode (Single-Tenant)

By default `ALLOW_MULTI_TENANT` is `"false"` and Worker invocation logging/tracing are disabled in `wrangler.jsonc` to avoid recording request paths in Cloudflare invocation logs. To enable your own private replay adapter route (`/<ACCESS_TOKEN>/manifest.json`):

```bash
npx wrangler secret put ACCESS_TOKEN
npx wrangler secret put SPORTS_REPLAY_BASE
npx wrangler secret put SPORTS_AIO_BASE
npm run deploy
```

> **Security note:** If you ever opt into `ALLOW_MULTI_TENANT="true"`, set `ALLOWED_UPSTREAM_HOSTS` in `wrangler.jsonc`, keep invocation logs disabled, and treat `/c/<base64url>/manifest.json` URLs as private secrets (the Base64URL path is reversible).

---

## Standalone PNG Artwork Endpoints

The renderer can be used directly without ESPN or Stremio (logo-free monogram mode):

```text
# Logo-free 320x480 matchup poster PNG
GET /api/v1/poster.png?l1=Chelsea&l2=Aston+Villa&b=PREMIER+LEAGUE&t=pl&m1=CHE&m2=AVL&h1=034694&h2=670e36&d=21+DEC+2026

# 512x288 16:9 hero backdrop PNG
GET /api/v1/banner.png?l1=Arsenal&l2=Real+Madrid&b=CHAMPIONS+LEAGUE&t=ucl&m1=ARS&m2=RMA

# 512x288 16:9 hub cover PNG (presets: sports_hero, premier_league, all_football, football_clubs, ufc, boxing, f1, motogp, nba, nfl, nhl, tennis)
GET /api/v1/hub.png?k=premier_league
```

Optional ESPN crest resolution is also available when passing `home`, `away`, and `league` (e.g., `?home=Chelsea&away=Aston+Villa&league=Premier+League`).

---

## Local Render Benchmark

Run `npm run bench` to reproduce timings on your machine (Node.js `v22+`, warm font atlas):
- See console output from `npm run bench` (typical warm local cinema-plate composite: `~7–11 ms` per PNG, `~150–185 KB`).

## Font Provenance & Licensing

- **Code:** [MIT License](LICENSE)
- **Bitmap font atlas (`src/fontAtlas.ts`):** Generated reproducibly via `uv run --with pillow python3 scripts/generate-font-atlas.py` from **Barlow Condensed Bold** ([SIL Open Font License 1.1](assets/fonts/OFL.txt)). See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
