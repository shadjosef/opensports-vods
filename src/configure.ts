import { buildNuvioCollectionExport } from "./config";
import type { StremioManifest } from "./types";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderConfigureHtml(
  origin: string,
  addonName: string,
  allowMultiTenant: boolean,
  defaultManifest: StremioManifest,
): string {
  const safeOrigin = escapeHtml(origin);
  const safeName = escapeHtml(addonName);
  const defaultCollectionJson = JSON.stringify(buildNuvioCollectionExport(origin, defaultManifest), null, 2).replace(
    /</g,
    "\\u003c",
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeName} — Self-Hosted Sports Metadata &amp; Poster Renderer</title>
<style>
  :root {
    --bg: #07090e;
    --panel: #0f131d;
    --panel-2: #151b28;
    --border: rgba(255,255,255,0.09);
    --text: #f3f6fc;
    --muted: #93a0b8;
    --accent: #38bdf8;
    --ok: #22c55e;
    --err: #f87171;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  .wrap { max-width: 980px; margin: 0 auto; padding: 36px 20px 72px; }
  header { margin-bottom: 24px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .pill { display: inline-flex; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: rgba(56,189,248,0.14); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.3); }
  h1 { margin: 0; font-size: 26px; }
  p.lead { margin: 8px 0 0; color: var(--muted); max-width: 740px; font-size: 14px; }
  .grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 20px; align-items: start; }
  @media (max-width: 840px) { .grid { grid-template-columns: 1fr; } }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 16px; padding: 20px; }
  .card h2 { margin: 0 0 10px; font-size: 16px; }
  .sub { font-size: 13px; color: var(--muted); margin: -4px 0 14px; }
  label.field { display: block; margin-bottom: 12px; }
  label.field span { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; color: #dbe4f3; }
  input[type="text"], input[type="url"] {
    width: 100%; padding: 9px 12px; border-radius: 10px;
    border: 1px solid var(--border); background: var(--panel-2); color: var(--text); font-size: 13px;
  }
  .checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 14px; }
  label.chk { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 10px; background: var(--panel-2); border: 1px solid var(--border); font-size: 13px; cursor: pointer; }
  .btns { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
  button, a.btn {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 9px 14px; border-radius: 10px; font-size: 13px; font-weight: 600;
    border: 1px solid var(--border); background: var(--panel-2); color: var(--text);
    text-decoration: none; cursor: pointer;
  }
  button.primary { background: #0284c7; border-color: transparent; }
  .outbox {
    margin-top: 12px; padding: 11px; border-radius: 10px;
    background: #06080d; border: 1px solid var(--border);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
    word-break: break-all; color: #93c5fd;
  }
  .poster-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  img.art { width: 100%; border-radius: 12px; border: 1px solid var(--border); background: #05070c; display: block; }
  .status { font-size: 12px; color: var(--ok); min-height: 18px; margin-top: 8px; }
  .err { font-size: 12px; color: var(--err); min-height: 18px; margin-top: 6px; }
  .warn { font-size: 12px; color: #fbbf24; background: rgba(251,191,36,0.08); border: 1px solid rgba(251,191,36,0.22); padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; }
  .note { font-size: 12px; color: var(--muted); margin-top: 18px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <h1>${safeName}</h1>
      <span class="pill">v0.1.0 · Self-Hosted · MIT</span>
    </div>
    <p class="lead">Self-hosted Stremio / Nuvio sports fixture metadata addon and pure-TypeScript PNG match poster &amp; 16:9 banner renderer. Fixture metadata mode serves no streams; experimental replay adapters are opt-in for private self-hosted deployments.</p>
  </header>

  <div class="grid">
    <section class="card">
      <h2>1. Install Manifest</h2>
      <p class="sub">Default mode serves ESPN fixture metadata &amp; PNG artwork only (no stream resolution yet). Treat any configured <code>/c/...</code> URL as a secret — it encodes your upstream manifest URLs in reversible Base64URL.</p>
      ${
        !allowMultiTenant
          ? `<div class="warn">Multi-tenant replay adapters are disabled by default (<code>ALLOW_MULTI_TENANT="false"</code>). Only fixture metadata and PNG artwork routes are active on this instance.</div>`
          : `<div class="warn">Warning: Do not enter personal debrid-bearing URLs on a third-party hosted instance. Only use experimental replay adapters on a Worker you own and control.</div>`
      }

      <label class="field">
        <span>Sports Replay Manifest URL (experimental, optional — HTTPS only)</span>
        <input id="sr" type="url" placeholder="https://example.workers.dev/.../manifest.json" ${!allowMultiTenant ? "disabled" : ""} />
      </label>

      <label class="field">
        <span>MediaFusion / Formulio / AIOStreams Manifest URL (experimental, optional — HTTPS only)</span>
        <input id="sa" type="url" placeholder="https://example.org/.../manifest.json" ${!allowMultiTenant ? "disabled" : ""} />
      </label>

      <label class="field">
        <span>Custom Addon Name (optional)</span>
        <input id="name" type="text" placeholder="OpenSports" maxlength="32" ${!allowMultiTenant ? "disabled" : ""} />
      </label>

      <div class="checks">
        <label class="chk"><input type="checkbox" id="httpOnly" checked ${!allowMultiTenant ? "disabled" : ""} /> HTTP streams only (strip P2P / .torrent)</label>
        <label class="chk"><input type="checkbox" id="excludeWrestling" checked ${!allowMultiTenant ? "disabled" : ""} /> Exclude WWE / AEW from UFC</label>
        <label class="chk"><input type="checkbox" class="cat" value="espn_events" checked /> Sports Fixtures (ESPN)</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="football" ${!allowMultiTenant ? "disabled" : ""} /> Football Replays</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="clubs" ${!allowMultiTenant ? "disabled" : ""} /> Football Clubs</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="ufc" ${!allowMultiTenant ? "disabled" : ""} /> UFC &amp; MMA</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="boxing" ${!allowMultiTenant ? "disabled" : ""} /> Boxing</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="motorsport" ${!allowMultiTenant ? "disabled" : ""} /> F1 &amp; MotoGP</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="nba" ${!allowMultiTenant ? "disabled" : ""} /> NBA &amp; Basketball</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="nfl" ${!allowMultiTenant ? "disabled" : ""} /> NFL &amp; NCAA</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="nhl" ${!allowMultiTenant ? "disabled" : ""} /> NHL Hockey</label>
        <label class="chk"><input type="checkbox" class="cat replay-cat" value="tennis" ${!allowMultiTenant ? "disabled" : ""} /> Tennis &amp; More</label>
      </div>

      <div class="outbox" id="manifestOut">${safeOrigin}/manifest.json</div>
      <div class="err" id="errBox"></div>
      <div class="btns">
        <button class="primary" id="copyBtn" type="button">Copy Manifest URL</button>
        <a class="btn" id="stremioBtn" href="stremio://${safeOrigin.replace(/^https?:\/\//, "")}/manifest.json">Open in Stremio</a>
        <button id="nuvioBtn" type="button">Copy Nuvio Collection JSON</button>
      </div>
      <div class="status" id="status"></div>
    </section>

    <aside class="card">
      <h2>2. PNG Poster &amp; Banner Preview</h2>
      <p class="sub">Rendered natively in PNG with Barlow Condensed Bold (SIL OFL 1.1). Supports logo-free monogram mode or optional ESPN crest resolution.</p>
      <div class="poster-row">
        <img id="pvPoster" class="art" alt="Match Poster PNG" src="${safeOrigin}/api/v1/poster.png?home=Chelsea&amp;away=Aston+Villa&amp;league=Premier+League&amp;date=21+DEC+2026&amp;v=6" />
        <img class="art" alt="Monogram Poster PNG" src="${safeOrigin}/api/v1/poster.png?l1=Bod%C3%B8%2FGlimt&amp;l2=Celtic&amp;b=CHAMPIONS+LEAGUE&amp;t=ucl&amp;m1=BG&amp;m2=CEL&amp;v=6" />
      </div>
      <div style="margin-top:12px;">
        <img class="art" alt="16:9 Hub Banner PNG" src="${safeOrigin}/api/v1/hub.png?k=premier_league&amp;v=6" />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;">
        <input id="pHome" type="text" value="Arsenal" placeholder="Home team" />
        <input id="pAway" type="text" value="Real Madrid" placeholder="Away team" />
      </div>
      <div class="btns">
        <button id="renderBtn" type="button">Preview Matchup PNG</button>
        <a class="btn" id="nuvioJsonLink" href="${safeOrigin}/api/v1/nuvio-collection.json" target="_blank" rel="noreferrer">View Nuvio JSON</a>
      </div>
    </aside>
  </div>

  <p class="note">OpenSports is an independent open-source project (MIT code license; Barlow Condensed Bold under SIL OFL 1.1). Team logos, league names, and fixture data belong to their respective rights holders and are not affiliated with or endorsed by OpenSports.</p>
</div>

<script>
const ORIGIN = ${JSON.stringify(origin)};
const ALLOW_MT = ${JSON.stringify(allowMultiTenant)};
const DEFAULT_COLLECTION = ${defaultCollectionJson};

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
}

function validateHttpsUrl(raw) {
  if (!raw) return { ok: true, value: "" };
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return { ok: false, error: "Upstream URLs must use https://" };
    if (u.username || u.password) return { ok: false, error: "Embedded credentials are not allowed" };
    if (u.port && u.port !== "443") return { ok: false, error: "Custom ports are not allowed" };
    return { ok: true, value: u.origin + u.pathname.replace(/\\/manifest\\.json$/i, "").replace(/\\/+$/, "") + u.search };
  } catch {
    return { ok: false, error: "Invalid URL format" };
  }
}

let currentConfigB64 = "";

function refresh() {
  const errBox = document.getElementById("errBox");
  errBox.textContent = "";
  if (!ALLOW_MT) {
    currentConfigB64 = "";
    const url = ORIGIN + "/manifest.json";
    document.getElementById("manifestOut").textContent = url;
    document.getElementById("stremioBtn").href = "stremio://" + url.replace(/^https?:\\/\\//, "");
    document.getElementById("nuvioJsonLink").href = ORIGIN + "/api/v1/nuvio-collection.json";
    return;
  }

  const srV = validateHttpsUrl((document.getElementById("sr").value || "").trim());
  const saV = validateHttpsUrl((document.getElementById("sa").value || "").trim());
  if (!srV.ok) { errBox.textContent = srV.error; return; }
  if (!saV.ok) { errBox.textContent = saV.error; return; }

  const name = (document.getElementById("name").value || "").trim();
  const httpOnly = document.getElementById("httpOnly").checked;
  const excludeWrestling = document.getElementById("excludeWrestling").checked;
  const cats = Array.from(document.querySelectorAll(".cat:checked")).map((el) => el.value);

  if (!srV.value && !saV.value && !name && cats.length === 1 && cats[0] === "espn_events") {
    currentConfigB64 = "";
    const url = ORIGIN + "/manifest.json";
    document.getElementById("manifestOut").textContent = url;
    document.getElementById("stremioBtn").href = "stremio://" + url.replace(/^https?:\\/\\//, "");
    document.getElementById("nuvioJsonLink").href = ORIGIN + "/api/v1/nuvio-collection.json";
    return;
  }

  const payload = { d: httpOnly ? 1 : 0, w: excludeWrestling ? 1 : 0, c: cats };
  if (srV.value) payload.sr = srV.value;
  if (saV.value) payload.sa = saV.value;
  if (name) payload.n = name;
  currentConfigB64 = toBase64Url(JSON.stringify(payload));
  const url = ORIGIN + "/c/" + currentConfigB64 + "/manifest.json";
  document.getElementById("manifestOut").textContent = url;
  document.getElementById("stremioBtn").href = "stremio://" + url.replace(/^https?:\\/\\//, "");
  document.getElementById("nuvioJsonLink").href = ORIGIN + "/c/" + currentConfigB64 + "/nuvio-collection.json";
}

async function copyText(text, okMsg) {
  const status = document.getElementById("status");
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = okMsg;
  } catch {
    status.textContent = "Clipboard access denied by browser — copy manually from the box above.";
  }
}

for (const el of document.querySelectorAll("input")) {
  el.addEventListener("input", refresh);
  el.addEventListener("change", refresh);
}

document.getElementById("copyBtn").addEventListener("click", () => {
  copyText(document.getElementById("manifestOut").textContent, "Manifest URL copied.");
});

document.getElementById("nuvioBtn").addEventListener("click", async () => {
  if (!currentConfigB64) {
    copyText(JSON.stringify(DEFAULT_COLLECTION, null, 2), "Copied fixture Nuvio Collection JSON.");
    return;
  }
  try {
    const res = await fetch(ORIGIN + "/c/" + currentConfigB64 + "/nuvio-collection.json");
    const json = await res.text();
    copyText(json, "Copied manifest-matched Nuvio Collection JSON.");
  } catch {
    document.getElementById("errBox").textContent = "Failed to fetch collection JSON.";
  }
});

document.getElementById("renderBtn").addEventListener("click", () => {
  const h = encodeURIComponent(document.getElementById("pHome").value.trim() || "Arsenal");
  const a = encodeURIComponent(document.getElementById("pAway").value.trim() || "Real Madrid");
  document.getElementById("pvPoster").src = ORIGIN + "/api/v1/poster.png?home=" + h + "&away=" + a + "&league=Champions+League&v=6";
});

refresh();
</script>
</body>
</html>`;
}
