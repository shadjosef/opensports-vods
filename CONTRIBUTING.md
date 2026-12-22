# Contributing to OpenSports

Contributions are welcome, especially around the standalone PNG renderer, parser edge cases, test fixtures, and upstream Stremio/AIOStreams interoperability.

## Guidelines

1. **Keep the renderer self-contained and measurable:**
   - Avoid pulling in heavy native/WASM dependencies so the Worker stays portable across Node and Cloudflare Workers.
   - Measure any changes to `src/artwork.ts` or `src/pngCodec.ts` with `npm run bench`.
2. **Font changes must be reproducible and openly licensed:**
   - Only use OFL/Apache/MIT fonts. Update `assets/fonts/`, `THIRD_PARTY_LICENSES.md`, and regenerate `src/fontAtlas.ts` via `scripts/generate-font-atlas.py`.
3. **Security & privacy defaults:**
   - Never commit API keys, personal manifest URLs, or tokens.
   - Keep `ALLOW_MULTI_TENANT="false"` and `observability.logs.enabled=false` as defaults in `wrangler.jsonc`.
   - Always serve `/stream/*` and personalized routes with `Cache-Control: private, no-store`.
   - Validate all external URLs through `sanitizeUpstreamBaseUrl()` and ESPN logo codes through `resolveSafeEspnImageUrl()`.
4. **Tests required for parser or route changes:**
   - Add concrete fixtures to `test/worker.test.ts` and verify `npm run typecheck && npm test` passes cleanly.
