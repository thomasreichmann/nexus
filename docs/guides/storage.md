---
title: S3 Storage Module
created: 2026-01-26
updated: 2026-12-03
status: active
tags:
    - guide
    - storage
    - s3
    - aws
aliases:
    - Storage Guide
    - S3 Guide
ai_summary: 'Usage guide for the S3 storage module API'
---

# S3 Storage Module

All S3 access from the app goes through `import { s3 } from '@/lib/storage'`.
Signatures, options and defaults are in the source, `apps/web/lib/storage/`,
one file per namespace. This guide holds what the code doesn't say.

## API Reference

| Function                                     | Purpose                                      |
| -------------------------------------------- | -------------------------------------------- |
| `presigned.put` / `.get`                     | Upload URL / download URL                    |
| `presigned.contentDisposition`               | Attachment header for any download URL       |
| `glacier.getObjectState`                     | One HEAD: storage class and restore state    |
| `objects.remove` / `.listAll`                | Soft delete / list every object              |
| `multipart.create` / `.complete` / `.abort`  | Start, finish or discard a multipart upload  |
| `multipart.signParts` / `.signPartsByNumber` | Part URLs: all parts / named parts           |
| `multipart.listParts` / `.listOpenKeys`      | Parts S3 holds / keys with an open upload    |
| `derived.get` / `.probe`                     | Thumbnail URL / check the bucket is readable |
| `artifacts.get`                              | Download URL for a restore zip               |
| `shares.put` / `.get`                        | Upload / download URL for a public share     |
| `*.isConfigured` (last three namespaces)     | Whether that bucket's env var is set         |

Rows above `derived` act on the files bucket.

## Buckets

- **files** (`S3_BUCKET`): versioned; a lifecycle rule moves objects to Deep
  Archive. Keys are stored on `files.s3_key`.
- **derived** (`S3_DERIVED_BUCKET`): thumbnails, written by the worker. The key
  is `thumbnailKey(file)` from `@nexus/db/repo/files`, never stored.
- **artifacts** (`S3_RETRIEVAL_ARTIFACTS_BUCKET`): restore zips, written by the
  zip worker, deleted by a lifecycle rule after 7 days. Keys are stored on
  `retrieval_artifacts.s3_key`.
- **shares** (`S3_SHARES_BUCKET`): files behind public 24-hour links. A
  lifecycle rule deletes each object a day after upload, for good. Keys are
  `${shareId}/${fileId}`, stored on `share_files.s3_key`.

The app can only read derived and artifacts, and only read and write shares
(`infra/terraform/iam.tf`), so it never deletes there. All three are optional
env: gate every call on `isConfigured()`, because the other functions throw
when the bucket is unset. Lifecycle rules are in `infra/terraform/s3.tf`.

## Object state and restores

- **S3 owns object state** (#416, `docs/ai/context.md`). Read it with
  `s3.glacier.getObjectState(key)` when a download or retrieve happens, never
  from a column. A HEAD is cheap enough to run per user action.
- Decide with `isReadable(state)`, not by comparing `availability` by hand.
  `isProbablyCold` is a UI hint only. Import both, `isObjectMissing` and the
  restore constants from `@nexus/db/objectState`, which also documents tiers
  and restore windows. `@/lib/storage` re-exports types only.
- **The app never calls `RestoreObject`**, and its IAM user can't (#468). To
  start a restore, write the retrieval rows and publish `initiate-restore`
  (`server/services/retrieval.ts`). The worker handler tells AWS (#423).
- Restores run at `DEFAULT_RESTORE_TIER` (`bulk`) unless the caller names a
  tier. User-facing copy promises "up to 48 hours", the Bulk figure.
  `expedited` is unavailable on Deep Archive.

## Deletes

`s3.objects.remove` is a soft delete, because the files bucket is versioned
(#383). S3 writes a delete marker, the key reads as missing at once, and the
bytes stay recoverable as a noncurrent version for 30 days, until the
`expire-noncurrent-versions` rule reclaims them. No caller frees S3 storage or
its cost at call time. The user's quota lives in the database and is
unaffected.

## Multipart uploads

Files of 100 MB or more (`MULTIPART_THRESHOLD`, `lib/upload/limits.ts`) upload
in parts.

- Fresh upload: `create`, then `signParts`. The client PUTs each part and
  keeps its ETag. Then `complete` with every `{ partNumber, etag }`.
- Resume: `listParts` is the source of truth, not client state. Sign only the
  missing parts with `signPartsByNumber` and feed `listParts`' ETags to
  `complete`.
- Part URLs expire after 1 hour. Re-sign with `signPartsByNumber`; don't
  restart the upload.
- The `abort-incomplete-multipart` rule removes what an upload that is never
  completed or aborted leaves, after 7 days.

## Download URLs

- `presigned.get`, `artifacts.get` and `shares.get` return a CloudFront signed
  URL when their bucket's domain is set (`CLOUDFRONT_FILES_DOMAIN`,
  `CLOUDFRONT_ARTIFACTS_DOMAIN`, `CLOUDFRONT_SHARES_DOMAIN`) and an S3
  presigned GET otherwise (#345). `filename`, `Range` and `expiresIn` work on
  both. `derived.get` always uses S3.
- A domain set without `CLOUDFRONT_KEY_PAIR_ID` and `CLOUDFRONT_PRIVATE_KEY`
  throws on the first download. Roll out in order: code, distributions, env.
- Mint `artifacts.get` URLs on the click, never ahead of it. The link lives an
  hour and the zip 7 days, so the ready email deep-links into the app.
- Cap `shares.get`'s `expiresIn` so no URL outlives the share link.
- `lib/storage/cloudfront.integration.test.ts` checks the CloudFront path
  against the real dev distributions.

## Error Handling

The module lets AWS SDK errors bubble up. Handle them in the service layer.
After a HEAD, map a missing object to a domain error and rethrow the rest, as
`getDownloadUrl` in `server/services/retrieval.ts` does:

```typescript
try {
    state = await s3.glacier.getObjectState(file.s3Key);
} catch (err) {
    if (isObjectMissing(err)) throw new NotFoundError('File', fileId);
    throw err;
}
```
