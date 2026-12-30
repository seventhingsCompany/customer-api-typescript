# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TypeScript SDK for the seventhings Customer API (`@seventhingscompany/customer-api`). It is a port of the Go SDK (`../customer-api-go`, the reference implementation) and the PHP SDK (`../customer-api-php`). It has zero runtime dependencies and uses only `fetch`, `FormData`, `Blob` and `AbortSignal`, so it must keep running on Node 22+, Bun, Deno, browsers and edge runtimes. Don't use Node-only APIs in `src/`; ESLint forbids `Buffer`, `process` and `require` there.

## Commands

```sh
npm test                              # unit tests (vitest)
npx vitest run tests/unit/auth.test.ts -t "refresh"   # single test
npm run typecheck && npm run lint     # tsc + eslint + prettier --check
npm run format                        # prettier --write
npm run build                         # tsup → dist/ (ESM + CJS + d.ts)
npm run check:package                 # build + publint + attw
scripts/run-integration.sh            # integration tests; needs .env (see .env.example)
npx tsx examples/demo/demo.ts         # live demo; needs SEVENTHINGS_* env vars
```

## Architecture

- `src/client.ts`: `SeventhingsClient` exposes one service per area (`client.objects`, `client.tasks`, ...), plus `ping()` and the raw `request()` escape hatch.
- `src/http.ts`: `HttpClient` (internal) builds URLs, sets headers (`Accept`, and `Content-Type` only when there is a JSON body), handles bearer auth, merges signal and timeout, waits for the rate limiter, and maps errors. It reads bodies fully into memory. Auth state lives in the shared `Session` object.
- `src/services/*.ts`: one class per area, all extending `Service`. `ResourceService` provides list, all, count, create, get and delete for the schema-free objects, rooms and locations.
- `src/models/*.ts`: public camelCase types, `as const` enums, and internal `*FromApi` / `*ToApi` mappers that convert to and from the API's snake_case. The mappers use the zero-value helpers in `models/wire.ts`. `src/index.ts` exports types and enums explicitly and never exports the mappers.
- `src/query.ts`: deep-object query encoding (`filter[f][op]=v`; `[]` suffix for like, not_like, in and nin).
- `src/rate-limit.ts`: internal FIFO `RateLimiter` (default 200 requests/minute per client, evenly spaced, abort-aware). `ClientOptions.rateLimit` overrides it; `0` disables.
- `src/helpers.ts`: Location, Location-UUID and Location-Id parsing, and the `paginate` async generator.

### Key Patterns

- Create endpoints return the new UUID from the `Location` header. File upload and catalog items prefer `Location-UUID`. CircularityHub returns an int from `Location-Id`.
- Schema-free resources are returned as `ResourceRecord` (`Record<string, unknown>`). `all()` yields `Fields` wrappers.
- Persons, rooms and locations are decoded as the API's flat field maps; there is no envelope unwrapping. Person identity comes from `person_uuid`, and the full field map is kept in `person.fields`.
- Rental create/update throw `RentalCaseRenterRequiredError` before HTTP when the renter is missing (the server 500s without one).
- Status ≥ 400 throws `ApiError` (with `headers` and `retryAfter()`; no automatic retries). Transport failures throw `NetworkError`. Aborts and timeouts propagate unwrapped.
- The unit-test helper `tests/unit/mock.ts` (`setup(handler)`) returns `{ client, calls, last }` with the recorded requests. It disables the rate limiter unless a test passes `rateLimit`.
- When adding an endpoint, check the Go SDK first and keep behaviour in parity.

### API v0.21728 additions

- **Name mapping from Go:** `CategoriesList` -> `categories.list`; `ObjectComments*` -> `objects.commentsList/commentCreate/commentDelete/commentResolve/commentReopen`; `ObjectPagedHistory` -> `objects.pagedHistory`; `TaskListPaged` -> `tasks.listPaged`; `UserListPaged` -> `users.listPaged`; `FilesListPaged` -> `files.listPaged`; `RentalCaseCreateWithResult` -> `rentals.createWithResult`. `objects.history`, `tasks.list` and `users.list` are `@deprecated` but keep working.
- Plain `page`/`perPage` endpoints (categories, comments) take `PageOptions`; history takes `HistoryListOptions`; filter/sort endpoints reuse `ListOptions` (`tasks.listPaged`, `files.listPaged`), `UserListOptions` or `PersonListOptions`. All encode filters through `encodeFilters` in `src/query.ts`.
- `tasks.listPaged` lowercases sort directions (`encodeListOptions(..., { lowercaseSort: true })`); `files.listPaged` drops `sort`. The wire `sort` of the task list may be `[]` or `{}`; `TaskListResponse.sort` is always an object.
- `rentals.create` delegates to `createWithResult`; `skippedObjectUuids` is never undefined (empty or unreadable 201 body gives `[]`). Create endpoints with `Location-UUID` (comments, rental cases) use `uuidFromLocationUuid`.
- Tags: `CreateTask.tags` / `CreateRentalCase.tags` are omitted when undefined or empty; `UpdateTask.tags` and `UpdateRentalCase.tags` (`string[] | null`) are omitted when undefined/null (never sent as `null`; the API keeps the stored tags, and servers predating tags reject a `tags` key on rental PUT with 400) while `[]` is sent and clears them. `UpdateRentalCase` also takes `notify` (omitted when undefined). Read models decode missing tags as `[]`, `notify`/`mayOpen`/`isMetaField` as `false`.
- `FieldDefinition.defaultValue` stays `unknown`; use `defaultValueStrings(def)` for MULTI_SELECT.
- **Live-server quirks (sdk-conformance-test instance, observed 2026-12-19):** the instance runs v0.21728 since 2026-12-19; every new endpoint (categories, object comments CRUD + resolve/reopen, paged-history, task-list, user-list), `tags`, `notify`, `may_open`, `is_meta_field` and the CATEGORY field type are verified live (no MULTI_SELECT field exists there yet). `orSkipIfNotDeployed` stays in `tests/integration/api-v21728.test.ts` so the suite still runs against older instances (404, or 400 "additional properties"). Task-list accepts only lowercase sort directions (uppercase answers 400; `tasks.listPaged` lowercases them) but echoes `sort` in UPPERCASE (`{"deadline":"DESC"}`), so tests compare case-insensitively. Update with `tags` omitted keeps stored tags, `tags: []` clears them (tasks and rental cases), `notify: false` on rental update sticks. `GET /files` honours `page`/`per_page`/`filter` and is no longer capped at 20; `GET /persons` honours `filter` and `quick_search` (quick_search overrides filter). An unknown `/persons` filter field answers 500, not the declared 400. Creating a rental case for an already reserved object still answers 400 "Rental case references are not available" instead of 201 with `skipped_object_uuids`. `/files` returns relative `data_uri`/`thumbnail_uri`.

### SDK v1.7.0 notes (keep in sync across the four SDKs)

- `UpdateRentalCase` status: omitted keeps the stored one. Allowed: confirmed after requested/rejected; borrowed after confirmed/pickup_overdue; rejected after requested/confirmed/pickup_overdue; completed after borrowed/return_overdue; requested from any. Others answer 400. New rental cases always start as requested, so create has no status.
- Task updates: an empty attachment list clears the files, an omitted one keeps them. A task reference sent without a status is read as open, so pass the stored one back.
- `/persons` ignores `sort_by`/`order`; the SDK sends `sort[field]=ASC|DESC`. The response has `sort`, not `sort_by`/`order`.
- `/users` ignores filters, `/user-list` honours them, so iterating all users uses `/user-list`.
- `python3 contract/check.py` must pass. `contract/check.py` and `contract/api.json` are the same file in all four SDKs.
