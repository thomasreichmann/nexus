---
title: Project Context
created: 2025-12-29
updated: 2026-12-03
status: active
tags:
    - ai
    - context
    - architecture
aliases:
    - Background
    - Project Overview
ai_summary: 'Deep background on project goals, architecture, and business logic'
---

# Project Context

Background the root `CLAUDE.md` doesn't cover.

## Users & Scope

- Users: photographers, video creators, small businesses with archival needs.
- Revenue: Stripe subscriptions tiered by storage (`packages/db/src/plans.ts`).
- Not built, by decision: mobile app, teams, developer API, advanced search, automation rules.
- Principles: keep it simple, keep components swappable, solve today's problems, security first.

## Technical Stack

- **Web:** Next.js 16 (App Router, RSC), React 19, tRPC v11, TanStack Query v5, TanStack Form, Zod v4.
- **UI:** Tailwind CSS v4, shadcn/ui, Lucide icons.
- **Data:** PostgreSQL on Supabase through Drizzle. BetterAuth (Drizzle adapter). Stripe subscriptions.
- **AWS (Terraform):** S3 with a lifecycle rule to Glacier Deep Archive. `apps/worker` Lambdas run SQS jobs and a 15-minute poll.
- **Tooling:** pnpm + Turborepo, Vitest + Playwright, deployed on Vercel.

## Data Model

Tables, in `packages/db/src/schema/`:

- `auth.ts`: `user`, `session`, `account`, `verification`
- `storage.ts`: `upload_batches`, `files`, `storage_usage`, `retrievals`, `retrieval_requests`, `retrieval_request_items`, `retrieval_artifacts`
- One table each: `subscriptions`, `invites`, `background_jobs` (`jobs.ts`), `webhook_events` (`webhooks.ts`); `shares.ts` has `shares` and `share_files`

A file belongs to a user and, optionally, an upload batch (one shoot). A retrieval request has one `retrievals` row per file. A multi-file request is delivered as zip `retrieval_artifacts`.

**S3 owns object state.** The DB records intent and actions: what we did,
when, under what policy. Object state is read from S3 at the moment it
matters. Nothing in the DB claims to know what S3 did (#416).

- There is no `files.storage_tier` column. Storage class comes from a
  `HeadObject` on download and retrieve (`interpretObjectState`). Never add
  a column that mirrors S3.
- There is no S3 event webhook. The worker's poll observes restore completion.
- The file list's cold marker is a guess from the lifecycle policy
  (`isProbablyCold`). Never use it to decide whether to restore.
- Storage metrics belong to CloudWatch `BucketSizeBytes`.

## Key Flows

**Upload:** the client gets a presigned PUT per file (multipart from 100 MB) and uploads straight to S3 → `confirmUpload` marks the file `available` → the worker generates a thumbnail → the lifecycle rule moves objects over 128 KB to Deep Archive, usually within 48 hours.

**Retrieval:** the request path writes a `retrievals` row per file and publishes `initiate-restore` → the worker `HeadObject`s each object and calls `RestoreObject` on the cold ones (Bulk tier by default, up to 48 hours) → the 15-minute poll observes completion, skipping rows still inside their tier's horizon → a single file downloads through a time-limited presigned URL; a multi-file request is built into zips.

## File Locations

- Web app, under `apps/web/`: pages in `app/`, shared components in `components/ui/`, feature components in `components/<area>/`, tRPC routers in `server/trpc/routers/`, services in `server/services/`, auth in `lib/auth/`, S3 in `lib/storage/`, env in `lib/env/`.
- Elsewhere: schema in `packages/db/src/schema/`, worker in `apps/worker/src/`, infrastructure in `infra/terraform/`.

## Related

- [[patterns|Code Patterns]]
- [[conventions|Conventions]]
- [[_index|Back to AI Docs]]
