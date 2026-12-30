# seventhings TypeScript SDK

TypeScript client for the seventhings Customer API (`{instance}/customer-api/v1`).
It has no runtime dependencies and is built on the standard `fetch` API, so it runs
on Node.js 22+, Bun, Deno, browsers and edge runtimes. It ships ESM, CommonJS and
type declarations.

## Installation

```sh
npm install @seventhingscompany/customer-api
```

## Quick Start

### Password Authentication

```ts
import { SeventhingsClient } from '@seventhingscompany/customer-api';

const client = await SeventhingsClient.withCredentials({
  instanceUrl: 'https://example.seventhings.com',
  username: 'user@example.com',
  password: 'secret',
  clientId: 'your-client-id',
});
```

### Pre-existing Token

```ts
const client = new SeventhingsClient({
  instanceUrl: 'https://example.seventhings.com',
  token: 'eyJ...',
});
```

### Manual Login and Refresh

```ts
const client = new SeventhingsClient({ instanceUrl: 'https://example.seventhings.com' });
const tok = await client.auth.login('user@example.com', 'secret', 'your-client-id');
// tok.accessToken is stored on the client; refresh before tok.expiresIn elapses:
await client.auth.refresh(tok.refreshToken);
await client.auth.revokeTokens();
```

### SSO Authentication

```ts
import { SSOAppTarget, SSOProviderName } from '@seventhingscompany/customer-api';

await client.auth.loginSSO(SSOProviderName.Azure, authCode, 'your-client-id', SSOAppTarget.Mobile);
```

The server requires `app_target`; omitting it sends `mobile`, the target for
codes obtained by external clients. See the
[SSO guide](https://api.seventhings.com/guides/sso/) for how to get a code.

## Usage

The client groups endpoints by area: `auth`, `objects`, `catalogItems`, `rooms`, `locations`,
`categories`, `persons`, `users`, `tasks`, `rentals`, `fieldDefinitions`, `files`,
`reports` and `circularityHub`. Every method takes an optional final
[`RequestOptions`](#cancellation--timeouts) argument.

### Ping

```ts
const { status, description } = await client.ping(); // no authentication needed
```

### Objects

Objects, rooms, locations and CircularityHub items have instance-defined
fields. The SDK returns them as plain records (`Record<string, unknown>`) keyed
by field key. To read values without casts, wrap a record in `Fields`:

```ts
import { Fields } from '@seventhingscompany/customer-api';

const uuid = await client.objects.create({ inventory_name: 'Laptop', barcode: 'LT-001' });
const obj = new Fields(await client.objects.get(uuid));
obj.string('inventory_name'); // 'Laptop'
obj.int('id'); // number | undefined
obj.time('purchase_date'); // Date | undefined

await client.objects.patch(uuid, { inventory_name: 'Laptop (IT)' });
await client.objects.getByBarcode('LT-001');
await client.objects.archive(uuid);
await client.objects.unarchive(uuid);
await client.objects.count();
await client.objects.delete(uuid);
```

Use `fieldDefinitions.missingMandatoryFields` to check a record before creating it:

```ts
const missing = await client.fieldDefinitions.missingMandatoryFields('asset', {
  inventory_name: 'Laptop',
});
```

### Categories

```ts
const cats = await client.categories.list({ page: 1, perPage: 50 });
cats.items; // { uuid, id, name, position }[]
cats.total; // all categories, not only this page
```

### Object Comments

```ts
const commentUuid = await client.objects.commentCreate(uuid, { text: 'The drawer jams.' });
const page = await client.objects.commentsList(uuid, { page: 1, perPage: 50 });
// page.items[]: uuid, text, writtenAt, author { uuid, name | null }, resolution { at, by } | null (null while open)
await client.objects.commentResolve(uuid, commentUuid); // PUT    .../comments/{uuid}/resolution
await client.objects.commentReopen(uuid, commentUuid); //  DELETE .../comments/{uuid}/resolution
await client.objects.commentDelete(uuid, commentUuid);
```

### History

Objects, rooms, locations, persons, tasks and rental cases have a paged change
history, newest first. The API returns 50 entries per page by default and at
most 200.

Object history is paged without a total; `hasMore` tells whether another page follows:

```ts
const page = await client.objects.pagedHistory(uuid, { page: 1, perPage: 20 });
page.items; // object entries are kept as returned by the API
page.hasMore;
```

`objects.history` (`GET /object/{uuid}/history`, with a `total`) is deprecated by
the API in favour of `pagedHistory`. The other areas return typed entries with a total:

```ts
const tasks = await client.tasks.history(taskUuid); // eventName, occurredAt, ...; page.total
```

### PDF Reports

```ts
const [template] = await client.reports.listTemplates();
const pdf: Uint8Array = await client.reports.create({
  reportTemplateUuid: template.uuid,
  objectUuids: [uuid],
});
```

### Files

```ts
// Accepts Blob, Uint8Array, ArrayBuffer or ReadableStream.
const fileUuid = await client.files.upload('manual.pdf', blob, { contentType: 'application/pdf' });
await client.objects.addFiles(uuid, [{ fieldKey: 'documents', fileUuid }]); // { status: 200 | 207, body }
await client.objects.removeFiles(uuid, [{ fieldKey: 'documents', fileUuid }]);

const meta = await client.files.get(fileUuid);
const bytes = await client.files.getData(fileUuid);

// Paged and filtered (fields: uuid, name, type, size, created_at; sort is not supported and not sent)
const files = await client.files.listPaged({
  page: 2,
  perPage: 100,
  filters: [Filter.like('name', 'invoice'), Filter.eq('type', 'application/pdf')],
}); // { items, page, perPage, total }
const thumb = await client.files.getThumbnail(fileUuid); // 150 x 100
const large = await client.files.getThumbnailWithSize(fileUuid, 320, 240);
```

`getThumbnailWithSize` fits the image within the box, keeping its aspect ratio.
Both dimensions must be integers from 1 to 2000. The API creates and caches each
new size, and answers 422 once a file has stored its maximum number of sizes.
The API has no endpoint for deleting files.

### Product Catalog

Catalog items are reusable master data for creating objects. Object field keys
carry a `catalog_object_` prefix; catalog metadata (`id`, `created_at`, ...) has
none. Requires the product catalog feature; otherwise calls fail with a 403.

```ts
import { Filter } from '@seventhingscompany/customer-api';

const itemUuid = await client.catalogItems.create({ catalog_object_inventory_name: 'Laptop' });
const item = await client.catalogItems.get(itemUuid);
item.fields.string('catalog_object_inventory_name');

// PUT replaces every field: missing fields are emptied. Objects created from the item are unchanged.
await client.catalogItems.update(itemUuid, {
  ...item.fields.data,
  catalog_object_inventory_name: 'Laptop 14"',
});

const page = await client.catalogItems.list({
  perPage: 10,
  filters: [Filter.like('catalog_object_inventory_name', 'Laptop')],
});
for await (const i of client.catalogItems.all()) console.log(i.uuid);
await client.catalogItems.delete(itemUuid);
```

### Tasks

```ts
import { Filter, SortDirection, TaskStatus } from '@seventhingscompany/customer-api';

const taskUuid = await client.tasks.create({
  title: 'Annual inspection',
  deadline: '2026-12-31',
  assignees: [userUuid],
  references: [{ type: 'asset', uuid }],
  reminders: [{ unit: 'days', value: 7 }], // optional; [] disables, value 0 = on the deadline
});
await client.tasks.updateStatus(taskUuid, TaskStatus.Closed);

// Paged list with filter and sort (replaces the deprecated tasks.list)
const page = await client.tasks.listPaged({
  page: 1,
  perPage: 50,
  sort: { deadline: SortDirection.Asc },
  filters: [Filter.in('tags', 'Summer festival'), Filter.eq('status', 'open')],
}); // { items, page, perPage, total, sort }
```

Tasks carry `tags` (1..64 characters each; the server deduplicates
case-insensitively). `tags` is omitted on create when undefined or empty;
`tasks.update` omits it when `undefined` or `null` (the stored tags are kept) and sends `[]` to clear them.
Filter fields of the task list: `uuid`, `status`, `deadline`, `author`,
`assignees`, `reference_type`, `title`, `slug`, `comment`, `created_at` and
`tags` (tags only supports `Filter.in`; an unknown field returns 400). Sort
directions are sent lowercase whichever case you pass. `tasks.list`
(`TaskListOptions`) is deprecated. `TaskReference.mayOpen` reports whether the
caller may open the referenced entity.

`tasks.update` and `rentals.update` are PUTs: send the complete record, not
only the changed fields. Omitted `reminders` are not sent; pass `[]` to disable
them.

### Rental Cases

`rentals.create` returns only the new UUID. The API may skip referenced objects
that are not reservable and report them in the 201 body; use
`rentals.createWithResult` to get `{ uuid, skippedObjectUuids }` (never
undefined; `[]` when nothing was skipped). `CreateRentalCase` also takes `tags`
and `notify` (both omitted when unset); `RentalCase` exposes `tags`, `notify`
and `RentalCaseReference.mayOpen`. `rentals.update` takes `tags` and `notify` too: `tags`
is omitted when `undefined` or `null` (stored tags kept) and `[]` clears them.

`status` in `rentals.update` moves the case to another status; leave it
unset to keep the stored one. The server allows only certain transitions
(confirmed after requested, borrowed after confirmed, completed after borrowed,
rejected after requested or confirmed) and answers others with 400.

```ts
const { uuid: id, skippedObjectUuids } = await client.rentals.createWithResult(input);
```

```ts
const rentalUuid = await client.rentals.create({
  title: 'Drill for site B',
  renter: { type: 'plain', value: 'Jane Doe' },
  references: [{ type: 'asset', uuid }],
  issueDate: '2026-01-10',
  dueDate: '2026-01-20',
  dueDateReminder: { unit: 'days', value: 1 },
  responsibleUserUuid: userUuid,
});

// Timed rental: reserves 08:00-10:00 UTC; due time is exclusive.
await client.rentals.create({
  title: 'Projector',
  renter: { type: 'user', value: userUuid },
  references: [{ type: 'asset', uuid }],
  isFullDay: false,
  issueAt: '2026-01-10T08:00:00+00:00',
  dueAt: '2026-01-10T10:00:00+00:00',
  issueDate: '2026-01-10',
  dueDate: '2026-01-10',
  responsibleUserUuid: userUuid,
});
```

`isFullDay: true` reserves whole UTC days from `issueDate` to `dueDate`. If
`isFullDay` is omitted, `issueAt`/`dueAt` decide: with both the case has times;
without them a new case is full-day, and an update keeps the stored kind and
moves its times to the given dates. Read rentals expose `isFullDay`, `issueAt`
and `dueAt` (null for full-day cases).

A renter is required: although the API description marks it optional, the
server fails without one, so `create` and `update` throw
`RentalCaseRenterRequiredError` before sending anything.

If the rental module is not enabled on the instance, calls throw an `ApiError`
whose `isFeatureInactive()` returns true.

### Locations and Rooms

```ts
const locationUuid = await client.locations.create({ name: 'HQ' });
const roomUuid = await client.rooms.create({ name: 'Server room', number: 'B-12', building_id: 1 });
const room = await client.rooms.patch(roomUuid, { name: 'Server room 2' }); // returns the updated room
```

Rooms and locations are returned as the API's flat field maps.

### Persons and Users

Persons are records managed in asset tracking. Users are login accounts and are
read-only through this API.

```ts
const personUuid = await client.persons.create({
  email: 'a@b.c',
  first_name: 'Ada',
  last_name: 'Lovelace',
});
const person = await client.persons.get(personUuid);
person.firstName; // typed common fields
person.fields.string('badge_no'); // every field, including custom ones (flat map; uuid from person_uuid)
await client.persons.patch(personUuid, { department: 'IT' });
await client.persons.createUser({ filter: { email: { like: ['@example.com'] } } });

const users = await client.users.listPaged({
  sortBy: 'lastname', // id | email | firstname | lastname
  order: 'asc',
  filters: [Filter.like('lastname', 'Miller')], // firstname, lastname, display_name, email
});
const me = await client.users.getById(tok.userId);

// Persons: filter, or quickSearch over name and e-mail (the server then ignores filters)
await client.persons.list({ filters: [Filter.like('email', '@example.com')] });
await client.persons.list({ quickSearch: 'Max Miller' });
```

`users.list` (`GET /users`) is deprecated in favour of `users.listPaged`.

### Field Definitions

New field types `FieldTypeName.Category` (`CATEGORY`) and `FieldTypeName.MultiSelect`
(`MULTI_SELECT`). `defaultValue` may be a list of strings for multi-select fields
(use `defaultValueStrings(def)`), and `isMetaField` (read-only) marks
system-managed fields.

```ts
import { allowedValues, isMandatory } from '@seventhingscompany/customer-api';

const defs = await client.fieldDefinitions.list('asset'); // 'asset' | 'room' | 'person'
defs.filter(isMandatory);
allowedValues(defs[0].fieldType); // dropdown options, if constrained
```

### CircularityHub

CircularityHub items and orders use numeric IDs instead of UUIDs.

```ts
const categories = await client.circularityHub.suggestCategory({
  filter: { status: { eq: 'active' } },
}); // Record<objectUuid, category> | null
const prices = categories && (await client.circularityHub.suggestRestPrice(categories));
await client.circularityHub.addObjects({ [uuid]: { category: 'Chairs', price: '25.00' } });

const orderId = await client.circularityHub.createOrder([1, 2]);
const order = await client.circularityHub.getOrder(orderId);
```

### Raw Requests

For endpoints the SDK does not wrap yet:

```ts
const res = await client.request('GET', 'some/new-endpoint', { query: 'page=1' });
res.status;
res.json();
```

## Filtering & Sorting

`list`, `count` and `all` on objects, rooms, locations, rentals and CircularityHub
take `ListOptions`:

```ts
import { Filter, SortDirection } from '@seventhingscompany/customer-api';

const items = await client.objects.list({
  page: 1,
  perPage: 50,
  sort: { updated_at: SortDirection.Desc }, // or [['a', 'ASC'], ['b', 'DESC']] for several keys
  filters: [
    Filter.eq('status', 'active'),
    Filter.in('category', 'IT', 'Furniture'),
    Filter.gteOrNull('purchase_date', '2024-01-01'),
  ],
});
```

The options are encoded as deep-object query parameters with literal brackets,
for example `sort[updated_at]=DESC&filter[category][in][]=IT`.

### Available Filter Operators

| Helper                                                  | Operator            | Meaning                              |
| ------------------------------------------------------- | ------------------- | ------------------------------------ |
| `Filter.eq` / `Filter.neq`                              | `eq` / `neq`        | equal / not equal                    |
| `Filter.gt` / `Filter.gte`                              | `gt` / `gte`        | greater than (or equal)              |
| `Filter.lt` / `Filter.lte`                              | `lt` / `lte`        | less than (or equal)                 |
| `Filter.gtOrNull`, `gteOrNull`, `ltOrNull`, `lteOrNull` | `*_or_null`         | as above, or the value is null       |
| `Filter.like` / `Filter.notLike`                        | `like` / `not_like` | contains (not) any of the substrings |
| `Filter.in` / `Filter.nin`                              | `in` / `nin`        | (not) in the set                     |

`tasks.listPaged` and `files.listPaged` take `ListOptions` too. Users and persons
take `{ page, perPage, sortBy, order, filters }` (persons also `quickSearch`)
instead; categories and object comments take `{ page, perPage }`. The deprecated
`tasks.list` takes simple filters (`status`, `deadlineFrom`, `deadlineTo`,
`assignee`, `author`, `referenceType`) and is not paginated.

## Pagination

`list()` returns a single page. `all()` iterates across every page:

```ts
for await (const obj of client.objects.all({
  perPage: 100,
  filters: [Filter.eq('status', 'active')],
})) {
  console.log(obj.uuid, obj.string('inventory_name')); // obj is a Fields
  if (done) break; // stops fetching further pages
}
```

`all()` is available on objects, rooms, locations, persons, users and rentals,
and as `allItems()` on CircularityHub. It ignores `page`, uses `perPage`
(default 100) as the page size, and stops at the first page with fewer than
`perPage` items. `files.list` returns only the first page (use `files.listPaged`),
and the deprecated `tasks.list` is not paginated (up to 10,000 tasks; use
`tasks.listPaged`).

## Error Handling

Responses with status 400 or higher throw an `ApiError`:

```ts
import { ApiError, isNotFound } from '@seventhingscompany/customer-api';

try {
  await client.objects.get(uuid);
} catch (err) {
  if (isNotFound(err)) {
    // ...
  } else if (err instanceof ApiError) {
    console.log(err.statusCode, err.status, err.body, err.json());
  }
  throw err;
}
```

Predicates are available as methods (`err.isNotFound()`) and as standalone
functions: `isNotFound`, `isUnauthorized`, `isForbidden`, `isConflict`,
`isRateLimited`, `isServerError` and `isFeatureInactive`. A denied login is a 403
whose `err.json()` is `{ detail: LoginDeniedReason }`.

`err.headers` holds the response headers. `err.retryAfter()` parses a standard
`Retry-After` header (seconds or HTTP date) into milliseconds, returning 0 for
past dates and `undefined` when the header is missing, repeated or invalid. The
SDK never retries on its own:

```ts
if (isRateLimited(err)) {
  const waitMs = (err as ApiError).retryAfter() ?? 1000;
  await new Promise((r) => setTimeout(r, waitMs));
  // resend if appropriate
}
```

Other errors:

- `RentalCaseRenterRequiredError` is thrown before sending a rental create/update without a renter.
- `SeventhingsError` is thrown for invalid thumbnail sizes before sending.
- `NetworkError` is thrown when no response was received (DNS, connection or TLS failure). The original error is in `err.cause`.
- Aborts and timeouts reject with the runtime's native `AbortError` / `TimeoutError`.

All SDK errors extend `SeventhingsError`.

## Cancellation & Timeouts

```ts
const client = new SeventhingsClient({ instanceUrl, token, timeoutMs: 30_000 }); // default for every call

await client.objects.list(undefined, { signal: controller.signal });
await client.reports.create(input, { timeoutMs: 120_000 }); // per-call override
```

Time spent waiting for the rate limiter counts against the timeout, and an
abort while queued rejects without sending.

## Rate Limiting

Each client sends at most **200 requests per minute** by default
(`DEFAULT_REQUESTS_PER_MINUTE`), evenly spaced (one every 300 ms) without
bursts; the first request goes out immediately. Every request shares the limit,
including authentication, uploads and downloads. Separate clients have separate
limits. Concurrent calls are sent in call order, and an aborted call does not
use up a slot.

```ts
new SeventhingsClient({ instanceUrl, token, rateLimit: 400 }); // 400 per minute
new SeventhingsClient({ instanceUrl, token, rateLimit: 0 }); // no throttling
```

## Custom fetch and Headers

```ts
const client = new SeventhingsClient({
  instanceUrl,
  token,
  fetch: myInstrumentedFetch,
  headers: { 'User-Agent': 'my-app/1.0' },
});
```

## Scope & Limitations

- **No automatic token refresh.** Call `client.auth.refresh(refreshToken)` yourself before the access token expires.
- **No automatic retry.** Add your own retry logic for transient failures.
- **Client-side pacing only.** Requests are throttled per client (see [Rate Limiting](#rate-limiting)), but a 429 is not retried.
- **CircularityHub uses integer IDs**; every other module uses UUID strings.
- **Dates are strings** as returned by the API (`YYYY-MM-DD` or `YYYY-MM-DD HH:mm:ss`, UTC). Use `Fields.time()` to parse one.

## Testing

### Unit Tests

```sh
npm test
```

Unit tests inject a recording `fetch` (see `tests/unit/mock.ts`). They do not
need network access.

### API contract check

`contract/check.py` compares the SDK with the API description stored in
`contract/api.json`; `contract/map.json` says where each schema lives and which
deviations are intended. It needs only Python 3.

```sh
python3 contract/check.py            # SDK against the stored description
python3 contract/check.py --live     # stored description against the published API
python3 contract/check.py --update   # take over the published description
```

CI runs the first check on every pull request and the second one weekly.

### Integration Tests

Integration tests run against a live instance. They create, modify and delete
their own records.

```sh
cp .env.example .env   # fill in real values
scripts/run-integration.sh
scripts/run-integration.sh persons   # only files matching "persons"
```

Tests are skipped when `SEVENTHINGS_BASE_URL`, `SEVENTHINGS_USERNAME`,
`SEVENTHINGS_PASSWORD` or `SEVENTHINGS_CLIENT_ID` is unset. They also skip
modules that are not enabled on the instance (rentals, CircularityHub). The API
v0.21728 tests (`tests/integration/api-v21728.test.ts`) also skip when run
against an older instance that does not serve a new endpoint (404) or rejects the
new request properties (`tags`, `notify`) as unknown (400).

### Demo

See [`examples/demo`](examples/demo/README.md).

## Development

```sh
npm run typecheck
npm run lint
npm run build          # dist/ (ESM + CJS + .d.ts)
npm run check:package  # publint + are-the-types-wrong
```

## Releasing

Releases are published to npm by `.github/workflows/release.yml` using npm
trusted publishing, which attaches provenance automatically. To release:

```sh
npm version 1.4.0 -m "chore: release %s"   # bumps package.json and creates tag v1.4.0
git push --follow-tags
```

The workflow runs every check and then publishes. It fails if the tag does not
match the version in `package.json`.

## License

MIT
