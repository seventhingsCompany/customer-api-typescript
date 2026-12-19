# Demo

An end-to-end tour of the SDK against a live seventhings instance: auth, objects
(CRUD, barcode lookup, archive, paged history with a fallback for older servers), reports, sorting/filtering/iteration,
files (including the filtered, paged `files.listPaged`) and custom thumbnail
sizes, the product catalog, tasks with optional reminders and tags, timed and
full-day rentals, persons, history and token revocation.

API v0.21728 steps: object comments (create, list, resolve, reopen, delete),
categories, task tags with `tasks.listPaged`, rentals via `createWithResult`
with tags and `notify`, `users.listPaged`, person filters and `quickSearch`, and
field-definition counts (meta, CATEGORY, MULTI_SELECT). Each logs a skip on
servers that predate it (404 or 400 "additional properties").

The demo creates, updates and deletes its own records only. Uploaded files
remain, because the API has no file-delete endpoint. Catalog and rental steps
are skipped when the instance lacks the feature.

```sh
cp .env.example .env   # fill in real values
set -a; source .env; set +a
npx tsx examples/demo/demo.ts
```

Required variables: `SEVENTHINGS_BASE_URL`, `SEVENTHINGS_USERNAME`,
`SEVENTHINGS_PASSWORD`, `SEVENTHINGS_CLIENT_ID`.

Optional:

- `SEVENTHINGS_RATE_LIMIT`: requests per minute (default 200, `0` disables).
