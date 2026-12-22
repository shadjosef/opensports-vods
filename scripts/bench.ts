// Reproducible local PNG render benchmark & sample image generator.
// Run with: npm run bench
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHeroBannerPng, renderHubCoverPng, renderPosterPng } from "../src/artwork";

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
  console.log(`${label.padEnd(28)} p50=${p50.toFixed(2)}ms  p95=${p95.toFixed(2)}ms  size=${last.byteLength}B`);
  return last;
}

async function main() {
  const outDir = resolve(process.cwd(), "docs/samples");
  mkdirSync(outDir, { recursive: true });

  const poster = await timeRuns("320x480 matchup poster", 15, () =>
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
    }),
  );

  const nordic = await timeRuns("320x480 Nordic/accent poster", 15, () =>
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
    }),
  );

  const banner = await timeRuns("512x288 16:9 hero banner", 15, () =>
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
    }),
  );

  const combat = await timeRuns("320x480 combat event poster", 15, () =>
    renderPosterPng({
      theme: "ufc",
      badge: "UFC 335",
      topLine: "Oliveira vs. Lopes",
      pill: "FULL EVENT",
      date: "13 DEC 2026",
      monogram1: "MMA",
      footer: "OPENSPORTS · FULL EVENT",
    }),
  );

  const hub = await timeRuns("512x288 16:9 hub cover", 15, () =>
    renderHubCoverPng({
      theme: "pl",
      badge: "ENGLAND · TOP FLIGHT",
      title: "PREMIER LEAGUE",
      subtitle: "MATCHDAY FIXTURES & REPLAYS",
    }),
  );

  writeFileSync(resolve(outDir, "poster_matchup.png"), poster);
  writeFileSync(resolve(outDir, "poster_nordic.png"), nordic);
  writeFileSync(resolve(outDir, "poster_combat.png"), combat);
  writeFileSync(resolve(outDir, "banner_16x9.png"), banner);
  writeFileSync(resolve(outDir, "hub_cover.png"), hub);
  console.log(`\nWrote 5 sample PNGs to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
