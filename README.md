# debucker

Local S3-compatible bucket inspector. Syncs object keys into SQLite and lets you browse, search, rename, and delete objects in a web UI.

Requires [Bun](https://bun.sh) (uses `bun:sqlite` and `Bun.serve`). You can drive scripts with npm.

## Setup

```bash
npm install
npm run dev
```

- UI: http://127.0.0.1:5173
- API: http://127.0.0.1:3847

Open **Settings**, add a bucket connection (access key, secret, endpoint, bucket name; optional CDN base URL). Credentials and the object index live under `data/buckets/{id}/` on your machine. Switch connections from the sidebar.

## Workflow

1. Settings — save connection; use **Test connection** before syncing.
2. Dashboard — **Sync bucket** lists keys into the local index (no file downloads).
3. Explorer — folder tree, FTS path search, per-object actions.

```bash
# Built UI + API on one port → http://127.0.0.1:3847
npm run build && npm run start

# Rebuild FTS after manual DB edits
npm run rebuild-search
```

## Data layout

`data/` is gitignored:

```
data/
  buckets.json              # registry + active connection id
  buckets/{id}/bucket.db    # credentials + object index
  buckets/{id}/paths.jsonl  # key dump from last sync
```

A legacy `data/bucket.db` is migrated into the first connection on startup.

```bash
npm run check:multi-bucket
```
