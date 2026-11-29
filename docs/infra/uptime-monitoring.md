---
title: Uptime Monitoring
created: 2026-08-12
updated: 2026-11-29
status: active
tags:
    - infra
    - monitoring
    - observability
aliases:
    - Uptime Monitoring
    - Health Check
ai_summary: 'How the deployed app is uptime-monitored: /api/health + the scheduled Uptime workflow'
---

# Uptime Monitoring

How the deployed app is monitored for availability. Created 2026-08-12 (#333, part of #326).

## What exists

| Piece                | Location                                 | Role                                                                              |
| -------------------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| Health endpoint      | `apps/web/app/api/health/route.ts`       | `GET /api/health` — 200 + `{ status, checks }` when the DB is reachable, 503 else |
| Pinger               | `.github/workflows/uptime.yml`           | Scheduled GET against prod + dev every ~15 min; a failed run is the alert         |
| Discord notification | `DISCORD_ALERT_WEBHOOK_URL` repo secret  | Posted by the workflow's `Notify Discord` step on failure                         |
| Email notification   | GitHub's built-in workflow-failure email | Sent to the workflow author on scheduled-run failure                              |

Monitored URLs:

- prod: `https://nexus.thomasar.dev/api/health`
- dev: `https://dev.nexus.thomasar.dev/api/health` (public since Vercel protection was disabled project-wide, #317/#320)

## Why this shape

The other scheduled checks ([[supabase-manual-setup|Supabase keepalive]], `s3-event-health.yml`) connect to the DB or AWS **directly from GitHub Actions** — a full app outage leaves all of them green. The Uptime workflow is the only check that goes through the deployed app over the public internet.

No third-party pinger (UptimeRobot/BetterStack were considered and rejected — no new external services). The known trade-off: this monitor is blind if GitHub Actions itself is down, and scheduled runs can be delayed under load, so treat detection latency as 15–30 min.

The workflow's Discord step is raw `curl`, not the shared `lib/alerts` module the other scheduled checks use — deliberately. Going through `lib/alerts` requires checkout + Node + pnpm install, and an outage alert must not depend on the repo toolchain being healthy. The cost is cosmetic: uptime alerts post as plain text instead of the styled embed every other alert gets.

> [!important] Escalation path is in-house, not SaaS.
> If monitoring must ever survive an Actions outage, build a small pinger in AWS via the existing `infra/` Terraform setup and the monorepo — do not add a third-party service.

## The health endpoint

`GET /api/health` is unauthenticated (the `proxy.ts` matcher only covers `/dashboard/*` and the auth pages) and `force-dynamic`. It runs `select 1` through the app's own drizzle connection (transaction pooler), so a green response means the deployed app can reach its database — not just that Vercel served a page.

Response bodies are deliberately generic (`ok`/`down` per check, nothing else): the route is public, so no driver errors, hostnames, or timing details. A 503 is expected control flow — it logs via `logger` but does not report to Sentry or `lib/alerts`; during a real outage the app can't deliver either, which is the whole reason the pinger is external to the app.

S3 is not checked here (kept DB-only for speed and fewer false 503s); tier drift and event-pipeline health have their own nightly workflow.

## Production serving the newest build

The `promotion` job in the same workflow (#574) catches production stuck on an older build, which the health ping can't see because the old build answers `/api/health` fine. A `main` build is created `STAGED` and promoted once its `Apply DB migrations (prod)` check passes (`apps/web/README.md` → Deployment); if that never happens, the domain keeps serving the previous build. That went unnoticed from 2026-11-24 to 2026-11-28.

`apps/web/scripts/check-prod-promotion.mjs` asks Vercel for the newest `READY` production deployment of `nexus-web` and for the deployment aliased to `nexus.thomasar.dev`, and fails when they differ and the newest has been ready for over 60 minutes. Older builds left `STAGED` behind a newer live one don't count. An intentional rollback also counts as behind until production is rolled forward.

- Needs the `VERCEL_TOKEN` secret that `env-parity.yml` uses. Unset, expired, or Vercel still erroring after three attempts all count as one failure, "check aborted". Read-only: three `GET`s.
- No pnpm install: a one-file sparse checkout run with the runner's own `node`, for the same reason the Discord step is raw `curl`.
- Alerts on the pings' Discord rail, but throttled (#584), because one cause can last days: the job goes red and posts once when a failure starts, then once every 24 hours while it lasts. The failing runs in between are green and carry a warning annotation that names the last alert. A healthy run forgets the failure, so the next one alerts at once. "Behind" for a given newest build and "check aborted" are throttled separately.
- The record of what alerted when is a small JSON file the job carries between runs in the Actions cache (keys `prod-promotion-alerts-<run id>-<attempt>`, newest wins). No entry, or an unreadable one, means alert. To make the next failing run alert again, delete those cache entries (`gh cache list --key prod-promotion-alerts-`, `gh cache delete <id>`).
- Recovery: re-run the stuck commit's failed `post-merge.yml` run (`gh run rerun <run-id> --failed`); the staged build promotes once the check passes.
- Run it locally: `VERCEL_TOKEN=... node apps/web/scripts/check-prod-promotion.mjs`.

## Changing the monitor

Everything lives in `.github/workflows/uptime.yml`:

- **Cadence**: the `cron` expression (nominal `*/15`).
- **URLs / environments**: the job matrix.
- **Timeout / retries**: the retry loop in the `GET` step (3 attempts, `--max-time 30` each, 10s apart) — transient blips retry before a run fails. Each attempt logs one line (HTTP status + latency); a failed run also gets an `::error` annotation and a step summary on the run page.
- **Discord**: the `DISCORD_ALERT_WEBHOOK_URL` repo secret (shared with `s3-event-health.yml`); unset degrades to a no-op.
- **Email**: GitHub notifies the workflow author when a scheduled run fails, per their GitHub notification settings — no config in-repo.
- **Manual run**: `workflow_dispatch` (Actions tab → Uptime → Run workflow), or `gh workflow run uptime.yml`.

During an outage the ping jobs alert once per run per environment (no dedup/cooldown); at the current cadence that's up to ~4 Discord messages an hour per environment until resolved or the schedule is paused (Actions tab → Uptime → ⋯ → Disable workflow). The `promotion` job is throttled instead, see above.

## Related

- [[supabase-manual-setup|Supabase Manual Setup]] — DB secrets the other scheduled checks depend on
- [[aws-manual-setup|AWS Manual Setup]] — AWS-side manual configuration
