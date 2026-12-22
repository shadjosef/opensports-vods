// Optional Wrangler secrets & deployment overrides merged into Cloudflare's generated Env.
interface Env {
  /** Optional comma-separated host allowlist for multi-tenant BYO upstream manifests. */
  ALLOWED_UPSTREAM_HOSTS?: string;
  /** Optional private single-tenant route token (`wrangler secret put ACCESS_TOKEN`). */
  ACCESS_TOKEN?: string;
  /** Optional private single-tenant Sports Replay base URL (`wrangler secret put SPORTS_REPLAY_BASE`). */
  SPORTS_REPLAY_BASE?: string;
  /** Optional private single-tenant MediaFusion/Formulio base URL (`wrangler secret put SPORTS_AIO_BASE`). */
  SPORTS_AIO_BASE?: string;
}
