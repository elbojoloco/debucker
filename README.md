# debucker

Browse, search, rename, and delete objects in an S3-compatible bucket (R2, S3, MinIO, …) from a local web UI. Object keys sync into SQLite; file bodies stay in the bucket.

Needs [Bun](https://bun.sh).

```bash
npm install
npm run dev
```

**Use:** Settings → add credentials (key, secret, endpoint, bucket; optional public CDN URL) → Test connection → Dashboard → Sync bucket → Explorer. Multiple connections live in the sidebar; each keeps its own index under `data/buckets/{id}/`.

```bash
npm run build && npm run start

# after hand-editing the DB
npm run rebuild-search
```

## Data

```
data/
  buckets.json              # registry + active id
  buckets/{id}/bucket.db    # credentials + object index
  buckets/{id}/paths.jsonl  # last sync key dump
```


