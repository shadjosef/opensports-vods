# Third-Party Licenses & Data Disclaimers

## Bundled Font Atlas (`src/fontAtlas.ts`, `assets/fonts/BarlowCondensed-Bold.ttf`)

The bitmap font atlas in `src/fontAtlas.ts` is generated reproducibly via
`scripts/generate-font-atlas.py` from **Barlow Condensed Bold** by Jeremy Tribby,
sourced from `google/fonts` (`ofl/barlowcondensed/BarlowCondensed-Bold.ttf`).

Barlow Condensed is licensed under the **SIL Open Font License, Version 1.1**.
See [`assets/fonts/OFL.txt`](assets/fonts/OFL.txt) for the full license text.

## Bundled Architectural Backdrop Plates (`public/plates/*.png`)

The 24 portrait and landscape stadium/arena atmospheric backdrop plates bundled in `public/plates/` are original, logo-free, text-free, person-free architectural plates created for this repository and released under the repository's MIT License.

## Third-Party Sports Data & Trademarks

This repository's **MIT license** applies solely to the source code in this
repository. It does **not** grant rights to any third-party data, schedules,
team crests, league marks, or streams:

- Team badges, league marks, and names belong to their respective clubs,
  leagues, and rights holders. No third-party logos are committed to this
  repository.
- Optional live fixture and team visual lookups query ESPN's public endpoints
  on demand and are governed by ESPN / Disney Terms of Use. OpenSports is an
  independent, unofficial open-source project and is not affiliated with or
  endorsed by ESPN, any sports league, Stremio, Nuvio, or any debrid provider.
- The artwork renderer supports logo-free monogram rendering when external
  logo lookups are disabled or unavailable.
