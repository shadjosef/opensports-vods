// Reproducible local PNG render benchmark & sample image generator.
// Run with: npm run bench
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHeroBannerPng, renderHubCoverPng, renderPosterPng } from "../src/artwork";
import { decodePng } from "../src/pngCodec";

async function loadPlate(name: string) {
  const buf = new Uint8Array(readFileSync(resolve(process.cwd(), "public/plates", name)));
  const img = await decodePng(buf);
  if (!img) throw new Error(`Failed to decode static plate: ${name}`);
  return img;
}

async function timeRuns(label: string, runs: number, fn: () => Promise<Uint8Array>): Promise<Uint8Array> {
  // Warmup (decompresses font atlas once per isolate)
  let last = await fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    last = await fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const p50 = times[Math.floor(times.length * 0.5)];
  const p95 = times[Math.floor(times.length * 0.95)];
  console.log(`${label.padEnd(32)} p50=${p50.toFixed(2)}ms  p95=${p95.toFixed(2)}ms  size=${last.byteLength}B`);
  return last;
}

async function main() {
  const outDir = resolve(process.cwd(), "docs/samples");
  mkdirSync(outDir, { recursive: true });

  const [pPl, pUcl, lUcl, pUfc, lPl] = await Promise.all([
    loadPlate("p_pl.png"),
    loadPlate("p_ucl.png"),
    loadPlate("l_ucl.png"),
    loadPlate("p_ufc.png"),
    loadPlate("l_pl.png"),
  ]);

  const poster = await timeRuns("320x480 cinema matchup poster", 15, () =>
    renderPosterPng({
      theme: "pl",
      badge: "PREMIER LEAGUE",
      topLine: "Chelsea",
      bottomLine: "Aston Villa",
      date: "21 DEC 2026",
      monogram1: "CHE",
      monogram2: "AVL",
      clubColor1: "034694",
      clubColor2: "670e36",
      footer: "OPENSPORTS · MATCHDAY",
      backdropPlate: pPl,
    }),
  );

  const nordic = await timeRuns("320x480 Nordic cinema poster", 15, () =>
    renderPosterPng({
      theme: "ucl",
      badge: "CHAMPIONS LEAGUE",
      topLine: "Bodø/Glimt",
      bottomLine: "Atlético Madrid",
      date: "10 DEC 2026",
      monogram1: "BG",
      monogram2: "ATM",
      clubColor1: "fde100",
      clubColor2: "cb3524",
      footer: "OPENSPORTS · MATCHDAY",
      backdropPlate: pUcl,
    }),
  );

  const banner = await timeRuns("512x288 16:9 cinema banner", 15, () =>
    renderHeroBannerPng({
      theme: "ucl",
      badge: "CHAMPIONS LEAGUE",
      topLine: "Arsenal",
      bottomLine: "Real Madrid",
      date: "18 DEC 2026",
      monogram1: "ARS",
      monogram2: "RMA",
      clubColor1: "ef0107",
      clubColor2: "febe10",
      backdropPlate: lUcl,
    }),
  );

  const combat = await timeRuns("320x480 Octagon cinema poster", 15, () =>
    renderPosterPng({
      theme: "ufc",
      badge: "UFC 335",
      topLine: "Oliveira vs. Lopes",
      pill: "FULL EVENT",
      date: "13 DEC 2026",
      monogram1: "MMA",
      footer: "OPENSPORTS · FULL EVENT",
      backdropPlate: pUfc,
    }),
  );

  const hub = await timeRuns("512x288 16:9 cinema hub cover", 15, () =>
    renderHubCoverPng({
      theme: "pl",
      badge: "ENGLAND · TOP FLIGHT",
      title: "PREMIER LEAGUE",
      subtitle: "MATCHDAY FIXTURES & REPLAYS",
      backdropPlate: lPl,
    }),
  );

  writeFileSync(resolve(outDir, "poster_matchup.png"), poster);
  writeFileSync(resolve(outDir, "poster_nordic.png"), nordic);
  writeFileSync(resolve(outDir, "poster_combat.png"), combat);
  writeFileSync(resolve(outDir, "banner_16x9.png"), banner);
  writeFileSync(resolve(outDir, "hub_cover.png"), hub);
  console.log(`\nWrote 5 cinema-plate sample PNGs to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
