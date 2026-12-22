# Upstream Integration Notes

Grounded, low-noise notes for collaborating with existing open-source projects in the Stremio / Nuvio / AIOStreams ecosystem.

---

## 1. `Viren070/AIOStreams` — Issue `#1239` (Custom-ID External Metadata Resolution)

**Issue:** `https://github.com/Viren070/AIOStreams/issues/1239` (*"feature request: Resolve custom addon IDs for built-in title searches"*)

### Context
AIOStreams' built-in searchers (`packages/core/src/builtins/base/debrid.ts`) currently reject custom ID namespaces that aren't `imdb`/`tmdb`/`tvdb`/`kitsu`/`mal`. Issue `#1239` proposes letting text-search built-ins query an owning metadata addon for display title, date, participants, and optional search aliases.

### Grounded Comment Draft (No Hype)

```markdown
I have a small self-hosted sports fixture metadata addon using custom event IDs (`espn:<sport>:<league>:<eventId>`) and can provide sample metadata responses (team matchups, combat cards, F1 weekends, dates, participants, and release-style query variants) for testing this proposal:

https://github.com/shadjosef/opensports-vods

Would sample fixtures covering team vs. non-team sports events help with the existing proof of concept, and is there a preferred extension schema for passing search aliases?
```

---

## 2. `mhdzumair/MediaFusion` — Optional Future Rust PR (Local Fallback Sports Posters)

**Verified files:** `backend/src/poster/sports.rs` and `backend/src/poster/mod.rs`

MediaFusion's Rust backend already includes `image`, `imageproc`, `cosmic-text`, bundled fonts, and Redis caching. Rather than proposing an external ESPN HTTP dependency (which introduces Akamai rate limits and logo-licensing concerns for public instances), a clean future upstream PR would be **deterministic local fallback matchup posters** rendered from event title, competition badge, and team monograms using MediaFusion's existing fonts whenever no upstream poster exists.

---

## Deferred Until Proven in Practice
- **AIOStreams Marketplace submission:** Defer until custom-ID stream resolution (`#1239`) exists or a public, rate-limited, explicitly licensed hosted service is proven stable.
- **Public multi-tenant hosting / Reddit promotion:** Keep focused on self-hosted `v0.1.0` quality first.
