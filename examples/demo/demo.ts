/**
 * End-to-end tour of the SDK against a live instance. Creates, updates and
 * deletes its own records; leaves existing data untouched.
 *
 *   SEVENTHINGS_BASE_URL=... SEVENTHINGS_USERNAME=... \
 *   SEVENTHINGS_PASSWORD=... SEVENTHINGS_CLIENT_ID=... npx tsx examples/demo/demo.ts
 *
 * Optional: SEVENTHINGS_RATE_LIMIT (requests per minute, 0 disables; default 200).
 */
import {
  AssetTrackingTemplate,
  Fields,
  Filter,
  DEFAULT_REQUESTS_PER_MINUTE,
  FieldTypeName,
  UserSortBy,
  defaultValueStrings,
  isApiError,
  isFeatureInactive,
  isForbidden,
  isNotFound,
  RentalCaseRenterRequiredError,
  SeventhingsClient,
  SortDirection,
  SortOrder,
  TaskStatus,
  type CreateRentalCase,
  type HistoryResponse,
  type ResourceRecord,
} from '../../src/index.js';

const log = (section: string, msg: string) => console.log(`[${section}] ${msg}`);
const section = (name: string, msg: string) => console.log(`\n=== ${name} ===\n[${name}] ${msg}`);

function requireEnv(key: string): string {
  const v = process.env[key];
  if (!v) {
    console.error(`missing environment variable ${key}`);
    process.exit(1);
  }
  return v;
}

function printHistory<T>(resource: string, page: HistoryResponse<T>) {
  log(
    'History',
    `${resource} — ${page.items.length} entries, page=${page.page} per_page=${page.perPage} total=${page.total}`,
  );
}

function resourceUuid(r: ResourceRecord, key: string): string {
  const f = new Fields(r);
  return f.string(key) || f.uuid;
}

async function expectGone(section: string, fetch: () => Promise<unknown>) {
  try {
    await fetch();
  } catch (err) {
    if (isNotFound(err)) return log(section, 'Confirmed deletion (404)');
    throw err;
  }
  throw new Error(`[${section}] expected 404 after deletion`);
}

/** True when the server predates the endpoint (404) or rejects a new property (400). */
function notDeployed(err: unknown): boolean {
  return (
    isNotFound(err) ||
    (isApiError(err) && err.statusCode === 400 && /additional propert/i.test(err.body))
  );
}

/** Runs a v0.21728 step; logs a skip and returns undefined on older servers. */
async function optional<T>(
  sec: string,
  what: string,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    if (!notDeployed(err)) throw err;
    log(sec, `Skipping ${what}: not available on this server`);
    return undefined;
  }
}

// A 64 x 48 solid-colour PNG for the thumbnail demo.
const DEMO_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAQ0lEQVR42u3PQQkAAAgEsItoMIMZywp+hcEKLNXzWgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQErhbkWbEeNF4M9QAAAABJRU5ErkJggg==';

async function main() {
  const baseUrl = requireEnv('SEVENTHINGS_BASE_URL');
  const username = requireEnv('SEVENTHINGS_USERNAME');
  const password = requireEnv('SEVENTHINGS_PASSWORD');
  const clientId = requireEnv('SEVENTHINGS_CLIENT_ID');
  const ts = Date.now();
  const historyOpts = { page: 1, perPage: 5 };

  // --- Auth -----------------------------------------------------------------
  const rateLimit = Number(process.env.SEVENTHINGS_RATE_LIMIT ?? DEFAULT_REQUESTS_PER_MINUTE);
  section('Auth', `Logging in (rate limit ${rateLimit > 0 ? `${rateLimit}/min` : 'off'})…`);
  const c = new SeventhingsClient({ instanceUrl: baseUrl, rateLimit });
  const tok = await c.auth.login(username, password, clientId);
  log('Auth', `Logged in — user_id=${tok.userId}, token=${tok.accessToken.slice(0, 20)}…`);

  // --- Objects --------------------------------------------------------------
  section('Objects', 'Listing objects…');
  const objs = await c.objects.list({ page: 1, perPage: 5 });
  log('Objects', `Listed ${objs.length} object(s) (first page, max 5)`);

  const newObj = { inventory_name: 'SDK Demo Object', barcode: `SDK-DEMO-${ts}` };
  const missing = await c.fieldDefinitions.missingMandatoryFields(
    AssetTrackingTemplate.Asset,
    newObj,
  );
  log(
    'Objects',
    missing.length
      ? `Heads up — instance requires unset mandatory field(s): ${missing.join(', ')}`
      : 'Payload satisfies all mandatory asset fields',
  );

  const objUuid = await c.objects.create(newObj);
  log('Objects', `Created object ${objUuid}`);

  const byBarcode = await c.objects.getByBarcode(newObj.barcode);
  log(
    'Objects',
    `Found by barcode ${newObj.barcode} — inventory_name=${String(byBarcode.inventory_name)}`,
  );

  await c.objects.patch(objUuid, { inventory_name: 'SDK Demo Object (updated)' });
  const updated = await c.objects.get(objUuid);
  log('Objects', `Patched object — inventory_name=${String(updated.inventory_name)}`);

  await c.objects.archive(objUuid);
  log('Objects', `Archived object ${objUuid}`);
  await c.objects.unarchive(objUuid);
  log('Objects', `Unarchived object ${objUuid}`);

  // Paged history reports hasMore instead of a total. Older servers answer
  // 404 for it, so fall back to the deprecated total-based endpoint.
  try {
    const paged = await c.objects.pagedHistory(objUuid, historyOpts);
    log(
      'History',
      `Objects: ${paged.items.length} entries, page=${paged.page} perPage=${paged.perPage} hasMore=${paged.hasMore}`,
    );
    for (const entry of paged.items) {
      log('History', `Object event: type=${String(entry.type)} date=${String(entry.date)}`);
    }
  } catch (err) {
    if (!isNotFound(err)) throw err;
    log('History', 'Paged object history not available on this server; using objects.history');
    // Deprecated, but the only option on older servers.
    const objectHistory = await c.objects.history(objUuid, historyOpts);
    printHistory('Objects', objectHistory);
    for (const entry of objectHistory.items) {
      log('History', `Object event: type=${String(entry.type)} date=${String(entry.date)}`);
    }
  }

  // --- Object comments (v0.21728) --------------------------------------------
  section('Comments', 'Writing, resolving and reopening a comment…');
  await optional('Comments', 'object comments', async () => {
    const commentUuid = await c.objects.commentCreate(objUuid, { text: 'SDK demo comment' });
    log('Comments', `Created comment ${commentUuid}`);
    const open = await c.objects.commentsList(objUuid, { page: 1, perPage: 5 });
    log('Comments', `Listed ${open.items.length} of ${open.total} comment(s), page=${open.page}`);
    for (const cm of open.items) {
      log('Comments', `  "${cm.text}" by ${cm.author.name ?? cm.author.uuid} at ${cm.writtenAt}`);
    }
    await c.objects.commentResolve(objUuid, commentUuid);
    const resolved = (await c.objects.commentsList(objUuid)).items.find(
      (x) => x.uuid === commentUuid,
    );
    log(
      'Comments',
      `Resolved: by ${resolved?.resolution?.by.name ?? '?'} at ${resolved?.resolution?.at}`,
    );
    await c.objects.commentReopen(objUuid, commentUuid);
    const reopened = (await c.objects.commentsList(objUuid)).items.find(
      (x) => x.uuid === commentUuid,
    );
    log('Comments', `Reopened: resolution=${JSON.stringify(reopened?.resolution)}`);
    await c.objects.commentDelete(objUuid, commentUuid);
    log('Comments', `Deleted comment ${commentUuid}`);
  });

  // --- Categories (v0.21728) -----------------------------------------------------
  section('Categories', 'Listing categories…');
  await optional('Categories', 'categories', async () => {
    const cats = await c.categories.list({ page: 1, perPage: 5 });
    log('Categories', `total=${cats.total}, first page has ${cats.items.length}`);
    for (const cat of cats.items.slice(0, 3)) log('Categories', `  • ${cat.name} (id=${cat.id})`);
  });

  // --- Reports --------------------------------------------------------------
  section('Reports', 'Listing PDF templates…');
  const templates = await c.reports.listTemplates();
  log('Reports', `Found ${templates.length} template(s)`);
  const [template] = templates;
  if (template) {
    const pdf = await c.reports.create({
      reportTemplateUuid: template.uuid,
      objectUuids: [objUuid],
    });
    log('Reports', `Rendered template "${template.name}" — ${pdf.byteLength} PDF bytes`);
  } else {
    log('Reports', 'Skipping generation: no PDF templates configured');
  }

  await c.objects.delete(objUuid);
  log('Objects', `Deleted object ${objUuid}`);
  await expectGone('Objects', () => c.objects.get(objUuid));

  // --- Sorting, filtering, iterating -----------------------------------------
  section('Objects', 'Fetching last 5 changed assets (sorted)…');
  const recent = await c.objects.list({
    page: 1,
    perPage: 5,
    sort: { updated_at: SortDirection.Desc },
  });
  recent.forEach((obj, i) => {
    const f = new Fields(obj);
    log(
      'Objects',
      `  ${i + 1}. ${f.string('inventory_name')} (updated_at=${f.string('updated_at')})`,
    );
  });

  section('Objects', 'Filtering assets by name containing "SDK"…');
  const filtered = await c.objects.list({
    perPage: 5,
    filters: [Filter.like('inventory_name', 'SDK')],
  });
  log('Objects', `Got ${filtered.length} asset(s) matching filter`);

  section('Objects', 'Iterating all assets with objects.all() (capped at 10)…');
  let seen = 0;
  for await (const obj of c.objects.all({ perPage: 50 })) {
    log('Objects', `  • ${obj.string('inventory_name')} (${obj.uuid})`);
    if (++seen >= 10) break;
  }
  log('Objects', `Iterated ${seen} asset(s) before stopping`);

  // --- Files ----------------------------------------------------------------
  section('Files', 'Uploading file…');
  const content = 'Hello from the seventhings TypeScript SDK demo!\n';
  const fileUuid = await c.files.upload('demo.txt', new Blob([content], { type: 'text/plain' }));
  const meta = await c.files.get(fileUuid);
  log('Files', `Uploaded ${fileUuid} — name=${meta.name}, type=${meta.type}, size=${meta.size}`);

  const hostUuid = await c.objects.create({
    inventory_name: 'SDK Demo File Host',
    barcode: `SDK-FILE-${ts}`,
  });
  const attachment = [{ fieldKey: 'documents', fileUuid }];
  const added = await c.objects.addFiles(hostUuid, attachment);
  log('Files', `Attached file to object ${hostUuid} (HTTP ${added.status})`);
  await c.objects.removeFiles(hostUuid, attachment);
  log('Files', `Removed file from object ${hostUuid}`);
  await c.objects.delete(hostUuid);
  log('Files', `Deleted temp object ${hostUuid}`);

  const png = Uint8Array.from(atob(DEMO_PNG), (ch) => ch.charCodeAt(0));
  const imageUuid = await c.files.upload('demo.png', png, { contentType: 'image/png' });
  const thumb = await c.files.getThumbnailWithSize(imageUuid, 32, 24);
  const cached = await c.files.getThumbnailWithSize(imageUuid, 32, 24);
  log(
    'Files',
    `32x24 thumbnail of ${imageUuid}: ${thumb.byteLength} bytes (cached copy ${cached.byteLength} bytes)`,
  );
  await optional('Files', 'paged file list', async () => {
    const page = await c.files.listPaged({
      page: 1,
      perPage: 5,
      filters: [Filter.like('name', 'demo')],
    });
    log(
      'Files',
      `files.listPaged (name like "demo"): ${page.items.length} of ${page.total}, page=${page.page} perPage=${page.perPage}`,
    );
    for (const f of page.items.slice(0, 3)) log('Files', `  • ${f.name} (${f.size} bytes)`);
  });
  log('Files', 'Uploaded files remain: the API has no file-delete endpoint');

  // --- Product catalog -------------------------------------------------------
  section('Catalog', 'Creating a catalog item…');
  const catalogName = `SDK Demo Catalog ${ts}`;
  try {
    const itemUuid = await c.catalogItems.create({ catalog_object_inventory_name: catalogName });
    log('Catalog', `Created catalog item ${itemUuid}`);
    const item = await c.catalogItems.get(itemUuid);
    await c.catalogItems.update(itemUuid, {
      ...item.fields.data,
      catalog_object_inventory_name: `${catalogName} (updated)`,
    });
    const page = await c.catalogItems.list({
      perPage: 5,
      filters: [Filter.eq('catalog_object_inventory_name', `${catalogName} (updated)`)],
    });
    log('Catalog', `PUT replaced fields; filter found ${page.items.length} of ${page.total}`);
    await c.catalogItems.delete(itemUuid);
    await expectGone('Catalog', () => c.catalogItems.get(itemUuid));
  } catch (err) {
    if (!isForbidden(err)) throw err;
    log('Catalog', 'Skipping: product catalog feature or permission unavailable');
  }

  // --- Tasks ----------------------------------------------------------------
  section('Tasks', 'Creating task…');
  const me = await c.users.getById(tok.userId);
  const taskObjUuid = await c.objects.create({
    inventory_name: 'SDK Demo Task Target',
    barcode: `SDK-TASK-${ts}`,
  });
  const newTask = {
    title: 'SDK Demo Task',
    deadline: `${new Date().getUTCFullYear() + 1}-12-31`,
    assignees: [me.uuid],
    references: [{ type: 'asset' as const, uuid: taskObjUuid }],
    reminders: [{ unit: 'days' as const, value: 1 }],
  };
  const runTag = `sdk-demo-${ts}`;
  let taskUuid = await optional('Tasks', 'task tags', () =>
    c.tasks.create({ ...newTask, tags: ['sdk-demo', 'Summer festival', runTag] }),
  );
  const tagsSupported = taskUuid !== undefined;
  taskUuid ??= await c.tasks.create(newTask);
  log('Tasks', `Created task ${taskUuid} referencing object ${taskObjUuid}`);
  if (tagsSupported) {
    const created = await c.tasks.get(taskUuid);
    log('Tasks', `Tags: ${JSON.stringify(created.tags)}, createdAt=${created.createdAt}`);
    for (const ref of created.references) {
      log('Tasks', `  reference ${ref.name} (${ref.type}) mayOpen=${ref.mayOpen}`);
    }
    await optional('Tasks', 'paged task list', async () => {
      const page = await c.tasks.listPaged({
        page: 1,
        perPage: 5,
        filters: [Filter.in('tags', runTag)],
        sort: { deadline: SortDirection.Desc },
      });
      log(
        'Tasks',
        `tasks.listPaged (tags in ${runTag}, deadline desc): ${page.items.length} of ${page.total}, found=${page.items.some((t) => t.uuid === taskUuid)}`,
      );
    });
  }

  const taskInput = {
    title: 'SDK Demo Task',
    deadline: `${new Date().getUTCFullYear() + 1}-12-31`,
    assignees: [me.uuid],
    references: [{ type: 'asset' as const, uuid: taskObjUuid }],
  };
  await c.tasks.update(taskUuid, { ...taskInput, reminders: [{ unit: 'days', value: 0 }] });
  log(
    'Tasks',
    `Reminder on the deadline: ${JSON.stringify((await c.tasks.get(taskUuid)).reminders)}`,
  );
  if (tagsSupported) {
    log(
      'Tasks',
      `Update without tags keeps them: ${JSON.stringify((await c.tasks.get(taskUuid)).tags)}`,
    );
  }
  await c.tasks.update(taskUuid, { ...taskInput, reminders: [] });
  log('Tasks', `Reminders disabled: ${JSON.stringify((await c.tasks.get(taskUuid)).reminders)}`);
  if (tagsSupported) {
    await c.tasks.update(taskUuid, { ...taskInput, reminders: [], tags: [] });
    log(
      'Tasks',
      `Cleared tags with tags: []: ${JSON.stringify((await c.tasks.get(taskUuid)).tags)}`,
    );
  }

  await c.tasks.updateStatus(taskUuid, TaskStatus.Closed);
  log('Tasks', 'Updated task status to closed');
  printHistory('Tasks', await c.tasks.history(taskUuid, historyOpts));

  await c.tasks.delete(taskUuid);
  await expectGone('Tasks', () => c.tasks.get(taskUuid));

  // --- Timed rentals ----------------------------------------------------------
  section('Rentals', 'Creating a timed rental…');
  const year = new Date().getUTCFullYear() + 1;
  const rentalInput: CreateRentalCase = {
    title: 'SDK Demo Timed Rental',
    renter: { type: 'plain', value: 'SDK Demo' },
    references: [{ type: 'asset', uuid: taskObjUuid }],
    isFullDay: false,
    issueAt: `${year}-03-01T10:00:00+02:00`,
    dueAt: `${year}-03-01T12:00:00+02:00`,
    issueDate: `${year}-03-01`,
    dueDate: `${year}-03-01`,
    responsibleUserUuid: me.uuid,
  };
  try {
    await c.rentals.create({ ...rentalInput, renter: undefined } as unknown as CreateRentalCase);
  } catch (err) {
    if (!(err instanceof RentalCaseRenterRequiredError)) throw err;
    log('Rentals', 'Missing renter rejected locally, before any request');
  }
  try {
    const tagged = await optional('Rentals', 'rental tags and notify', () =>
      c.rentals.createWithResult({
        ...rentalInput,
        tags: ['sdk-demo', 'Summer festival'],
        notify: true,
      }),
    );
    const result = tagged ?? (await c.rentals.createWithResult(rentalInput));
    const rentalUuid = result.uuid;
    log('Rentals', `skippedObjectUuids: ${JSON.stringify(result.skippedObjectUuids)}`);
    const timed = await c.rentals.get(rentalUuid);
    log('Rentals', `Created ${rentalUuid}: ${timed.issueAt} → ${timed.dueAt} (UTC)`);
    if (tagged) {
      log(
        'Rentals',
        `Tags: ${JSON.stringify(timed.tags)}, notify=${timed.notify}, createdAt=${timed.createdAt}`,
      );
      for (const ref of timed.references)
        log('Rentals', `  reference ${ref.uuid} mayOpen=${ref.mayOpen}`);
      const upd = await optional('Rentals', 'rental notify/tags update', async () => {
        await c.rentals.update(rentalUuid, {
          ...rentalInput,
          notify: false,
          tags: ['sdk-demo-updated'],
        });
        return c.rentals.get(rentalUuid);
      });
      if (upd) log('Rentals', `Updated: notify=${upd.notify}, tags=${JSON.stringify(upd.tags)}`);
    }
    await c.rentals.update(rentalUuid, {
      ...rentalInput,
      isFullDay: true,
      issueAt: undefined,
      dueAt: undefined,
      dueDate: `${year}-03-02`,
    });
    const fullDay = await c.rentals.get(rentalUuid);
    log(
      'Rentals',
      `Converted to full-day: isFullDay=${fullDay.isFullDay} ${fullDay.issueDate} → ${fullDay.dueDate}`,
    );
    await c.rentals.delete(rentalUuid);
    await expectGone('Rentals', () => c.rentals.get(rentalUuid));
  } catch (err) {
    if (!isFeatureInactive(err)) throw err;
    log('Rentals', 'Skipping: rental module not active');
  }
  await c.objects.delete(taskObjUuid);

  // --- Users (v0.21728) ---------------------------------------------------------
  section('Users', 'Listing users (filtered, sorted by lastname)…');
  await optional('Users', 'paged user list', async () => {
    const needle = me.lastName ? me.lastName.slice(0, 3) : '@';
    const field = me.lastName ? 'lastname' : 'email';
    const users = await c.users.listPaged({
      page: 1,
      perPage: 5,
      sortBy: UserSortBy.Lastname,
      order: SortOrder.Asc,
      filters: [Filter.like(field, needle)],
    });
    log(
      'Users',
      `users.listPaged (${field} like "${needle}"): ${users.items.length} of ${users.total}, sortBy=${users.sortBy} order=${users.order}`,
    );
    for (const u of users.items)
      log('Users', `  • ${u.lastName ?? ''} ${u.firstName ?? ''} <${u.email}>`);
  });

  // --- Persons --------------------------------------------------------------
  section('Persons', 'Counting and listing persons…');
  log('Persons', `persons.count() → ${await c.persons.count()} person(s)`);
  const persons = await c.persons.list({ page: 1, perPage: 5, sortBy: 'id', order: SortOrder.Asc });
  persons.items.forEach((p, i) => {
    log('Persons', `  ${i + 1}. id=${p.id} ${p.firstName ?? ''} ${p.lastName ?? ''} <${p.email}>`);
  });
  const [firstPerson] = persons.items;
  if (firstPerson) {
    const byId = await c.persons.getById(firstPerson.id);
    log('Persons', `persons.getById(${firstPerson.id}) → uuid=${byId.uuid}`);
  }

  const required = await c.fieldDefinitions.mandatory(AssetTrackingTemplate.Person);
  log(
    'Persons',
    required.length
      ? `Instance-required person field(s): ${required.map((d) => d.fieldKey).join(', ')}`
      : 'No custom mandatory person fields configured',
  );

  const email = `sdk.demo+${ts}@example.com`;
  const personUuid = await c.persons.create({ email, first_name: 'SDK', last_name: 'Demo' });
  log('Persons', `Created person ${personUuid} <${email}>`);
  const byEmail = await c.persons.list({ perPage: 5, filters: [Filter.like('email', email)] });
  log('Persons', `Filter email like "${email}": ${byEmail.items.length} of ${byEmail.total}`);
  const quick = await c.persons.list({ perPage: 5, quickSearch: 'SDK' });
  log('Persons', `quickSearch "SDK": ${quick.items.length} of ${quick.total}`);
  await c.persons.patch(personUuid, { department: 'IT' });
  log('Persons', 'Patched person (department=IT)');
  const personHistory = await c.persons.history(personUuid, historyOpts);
  printHistory('Persons', personHistory);
  for (const entry of personHistory.items) {
    log('History', `Person event: ${entry.eventName} at ${entry.occurredAt}`);
  }
  await c.persons.delete(personUuid);
  await expectGone('Persons', () => c.persons.get(personUuid));

  // --- Field definitions (v0.21728) --------------------------------------------
  section('Fields', 'Inspecting asset field definitions…');
  const defs = await c.fieldDefinitions.list(AssetTrackingTemplate.Asset);
  const multi = defs.filter((d) => d.fieldType.name === FieldTypeName.MultiSelect);
  log(
    'Fields',
    `${defs.length} definition(s): isMetaField=${defs.filter((d) => d.isMetaField).length}, CATEGORY=${defs.filter((d) => d.fieldType.name === FieldTypeName.Category).length}, MULTI_SELECT=${multi.length}`,
  );
  for (const d of multi) {
    log('Fields', `  ${d.fieldKey} default=${JSON.stringify(defaultValueStrings(d) ?? null)}`);
  }

  // --- History of existing resources -------------------------------------------
  section('History', 'Reading history for existing resources…');
  const [room] = await c.rooms.list({ perPage: 1 });
  if (room)
    printHistory('Rooms', await c.rooms.history(resourceUuid(room, 'room_uuid'), historyOpts));
  const [location] = await c.locations.list({ perPage: 1 });
  if (location) {
    const uuid = resourceUuid(location, 'location_uuid');
    printHistory('Locations', await c.locations.history(uuid, historyOpts));
  }
  try {
    const [rental] = await c.rentals.list({ perPage: 1 });
    if (rental) printHistory('Rentals', await c.rentals.history(rental.uuid, historyOpts));
  } catch (err) {
    if (!isFeatureInactive(err)) throw err;
    log('History', 'Skipping rental history: rental module not active');
  }

  // --- Revoke -----------------------------------------------------------------
  section('Auth', 'Revoking tokens…');
  await c.auth.revokeTokens();
  log('Auth', 'Tokens revoked');
  console.log('\nDone — all steps completed successfully.');
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
