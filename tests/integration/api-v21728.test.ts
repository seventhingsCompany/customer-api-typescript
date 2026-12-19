import { describe, expect, it } from 'vitest';
import {
  defaultValueStrings,
  Filter,
  FieldTypeName,
  isApiError,
  isNotFound,
  SortDirection,
  SortOrder,
  UserSortBy,
} from '../../src/index.js';
import { cleanup, client, missingEnv, orSkipIfNotDeployed, tempObject, unique } from './env.js';

async function firstUserUuid() {
  const c = await client();
  // The deprecated endpoint exists on every server version.
  const { items } = await c.users.list({ perPage: 1 });
  if (!items[0]) throw new Error('instance has no users');
  return items[0].uuid;
}

describe.skipIf(missingEnv)('API v0.21728', () => {
  it('categories.list', async (ctx) => {
    const c = await client();
    const res = await orSkipIfNotDeployed(ctx, 'categories.list', () =>
      c.categories.list({ page: 1, perPage: 2 }),
    );
    expect(res.page).toBe(1);
    expect(res.perPage).toBe(2);
    expect(res.items.length).toBeLessThanOrEqual(2);
    expect(res.total).toBeGreaterThanOrEqual(res.items.length);
    for (const cat of res.items) {
      expect(cat.uuid).not.toBe('');
      expect(cat.name).not.toBe('');
    }
  });

  it('object comments lifecycle', async (ctx) => {
    const c = await client();
    const obj = await tempObject(c, 'comment');

    const empty = await orSkipIfNotDeployed(ctx, 'objects.commentsList', () =>
      c.objects.commentsList(obj),
    );
    expect(empty.total).toBe(0);
    expect(empty.items).toEqual([]);

    const uuid = await c.objects.commentCreate(obj, { text: 'ts integration comment' });
    cleanup(() => c.objects.commentDelete(obj, uuid));

    const find = async () =>
      (await c.objects.commentsList(obj, { page: 1, perPage: 10 })).items.find(
        (i) => i.uuid === uuid,
      );

    const open = await find();
    expect(open?.text).toBe('ts integration comment');
    expect(open?.resolution).toBeNull();
    expect(open?.author.uuid).not.toBe('');
    expect(open?.writtenAt).not.toBe('');

    await c.objects.commentResolve(obj, uuid);
    const resolved = await find();
    expect(resolved?.resolution?.at).toBeTruthy();
    expect(resolved?.resolution?.by.uuid).toBeTruthy();

    await c.objects.commentReopen(obj, uuid);
    expect((await find())?.resolution).toBeNull();

    await c.objects.commentDelete(obj, uuid);
    expect(await find()).toBeUndefined();
    await expect(c.objects.commentDelete(obj, uuid)).rejects.toSatisfy(isNotFound);

    await expect(c.objects.commentCreate(obj, { text: '' })).rejects.toSatisfy(
      (e) => isApiError(e) && e.statusCode === 400,
    );
  });

  it('objects.pagedHistory walks two pages', async (ctx) => {
    const c = await client();
    const obj = await tempObject(c, 'phist');
    for (let i = 0; i < 2; i++) {
      await c.objects.patch(obj, { inventory_name: `ts-int-phist-renamed-${unique()}` });
    }
    const first = await orSkipIfNotDeployed(ctx, 'objects.pagedHistory', () =>
      c.objects.pagedHistory(obj, { page: 1, perPage: 1 }),
    );
    expect(first.page).toBe(1);
    expect(first.perPage).toBe(1);
    expect(first.items).toHaveLength(1);
    expect(first.hasMore).toBe(true);

    const both = await c.objects.pagedHistory(obj, { page: 1, perPage: 2 });
    const second = await c.objects.pagedHistory(obj, { page: 2, perPage: 1 });
    expect(both.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(second.page).toBe(2);
    expect(both.items[0]?.type).toBe(first.items[0]?.type);
    expect(both.items[1]?.type).toBe(second.items[0]?.type);
  });

  it('tasks.listPaged with tags, filters and sort', async (ctx) => {
    const c = await client();
    const ref = await tempObject(c, 'tlref');
    const user = await firstUserUuid();
    const suffix = unique();
    const tag = `ts-tag-${suffix}`;
    const input = {
      title: `ts-int-tasklist-${suffix}`,
      deadline: '2099-12-31',
      assignees: [user],
      references: [{ type: 'asset' as const, uuid: ref }],
      reminders: [],
    };

    const uuid = await orSkipIfNotDeployed(ctx, 'tasks.create with tags', () =>
      c.tasks.create({ ...input, tags: [tag, tag.toUpperCase()] }),
    );
    cleanup(() => c.tasks.delete(uuid));

    const task = await c.tasks.get(uuid);
    expect(task.tags).toHaveLength(1);
    expect(task.tags[0]?.toLowerCase()).toBe(tag);

    const list = await orSkipIfNotDeployed(ctx, 'tasks.listPaged', () =>
      c.tasks.listPaged({
        page: 1,
        perPage: 5,
        sort: { deadline: SortDirection.Desc },
        filters: [Filter.in('tags', tag.toUpperCase())],
      }),
    );
    expect(list.total).toBe(1);
    expect(list.items.map((t) => t.uuid)).toEqual([uuid]);
    expect(list.page).toBe(1);
    expect(list.perPage).toBe(5);
    // The API accepts lowercase directions but echoes them in UPPERCASE.
    expect(list.sort.deadline?.toLowerCase()).toBe('desc');
    expect(list.items[0]?.createdAt).not.toBe('');
    expect(list.items[0]?.references[0]?.mayOpen).toBe(true);

    const byTitle = await c.tasks.listPaged({
      filters: [Filter.like('title', input.title), Filter.eq('status', 'open')],
    });
    expect(byTitle.total).toBe(1);

    await c.tasks.update(uuid, { ...input, tags: [`other-${suffix}`] });
    expect((await c.tasks.get(uuid)).tags).toEqual([`other-${suffix}`]);
    // Omitted tags keep the stored tags; [] clears them.
    await c.tasks.update(uuid, input);
    expect((await c.tasks.get(uuid)).tags).toEqual([`other-${suffix}`]);
    await c.tasks.update(uuid, { ...input, tags: [] });
    expect((await c.tasks.get(uuid)).tags).toEqual([]);

    await expect(c.tasks.listPaged({ filters: [Filter.eq('bogus', '1')] })).rejects.toSatisfy(
      (e) => isApiError(e) && e.statusCode === 400,
    );
  });

  it('users.listPaged sorts and filters', async (ctx) => {
    const c = await client();
    const all = await orSkipIfNotDeployed(ctx, 'users.listPaged', () =>
      c.users.listPaged({
        page: 1,
        perPage: 2,
        sortBy: UserSortBy.Email,
        order: SortOrder.Desc,
      }),
    );
    expect(all.page).toBe(1);
    expect(all.perPage).toBe(2);
    expect(all.sortBy).toBe('email');
    expect(all.order).toBe('desc');
    expect(all.items.length).toBeGreaterThan(0);
    const emails = all.items.map((u) => u.email);
    expect(emails).toEqual([...emails].sort().reverse());

    const want = all.items[0]!;
    const eq = await c.users.listPaged({ filters: [Filter.eq('email', want.email)] });
    expect(eq.total).toBe(1);
    expect(eq.items[0]?.uuid).toBe(want.uuid);
    const like = await c.users.listPaged({
      filters: [Filter.like('email', want.email.slice(0, 3))],
    });
    expect(like.total).toBeGreaterThanOrEqual(1);

    await expect(c.users.listPaged({ filters: [Filter.eq('bogus', '1')] })).rejects.toSatisfy(
      (e) => isApiError(e) && e.statusCode === 400,
    );
  });

  it('files.listPaged pages and filters', async () => {
    const c = await client();
    const name = `ts-int-files-paged-${unique()}.txt`;
    // Files cannot be deleted through the API; they remain on the test instance.
    const uuid = await c.files.upload(name, new Blob(['files paged'], { type: 'text/plain' }));

    const first = await c.files.listPaged({ page: 1, perPage: 2 });
    expect(first.page).toBe(1);
    expect(first.perPage).toBe(2);
    expect(first.items).toHaveLength(2);
    expect(first.total).toBeGreaterThanOrEqual(3);
    const second = await c.files.listPaged({ page: 2, perPage: 2 });
    expect(second.page).toBe(2);
    expect(second.items[0]?.uuid).not.toBe(first.items[0]?.uuid);

    const byName = await c.files.listPaged({ filters: [Filter.eq('name', name)] });
    expect(byName.total).toBe(1);
    expect(byName.items[0]?.uuid).toBe(uuid);

    const byLike = await c.files.listPaged({
      filters: [Filter.like('name', 'ts-int-files-paged-')],
    });
    expect(byLike.total).toBeGreaterThanOrEqual(1);

    const byType = await c.files.listPaged({
      perPage: 50,
      filters: [Filter.eq('type', 'text/plain')],
    });
    expect(byType.total).toBeGreaterThanOrEqual(1);
    for (const f of byType.items) expect(f.type).toBe('text/plain');

    // sort is not supported by the endpoint and must not be sent.
    await c.files.listPaged({ sort: { name: SortDirection.Asc }, perPage: 1 });
  });

  it('persons filter and quickSearch', async (ctx) => {
    const c = await client();
    const base = await c.persons.list({ perPage: 5 });
    const email = base.items.find((p) => p.email)?.email;
    if (!email) return ctx.skip('no person with an e-mail to search for');

    const eq = await c.persons.list({ filters: [Filter.eq('email', email)] });
    expect(eq.total).toBeGreaterThanOrEqual(1);
    expect(eq.items.some((p) => p.email === email)).toBe(true);

    const none = await c.persons.list({
      filters: [Filter.eq('email', `nobody-${unique()}@example.invalid`)],
    });
    expect(none.total).toBe(0);
    expect(none.items).toEqual([]);

    const quick = await c.persons.list({ quickSearch: email });
    expect(quick.items.some((p) => p.email === email)).toBe(true);
    // quick_search takes the place of filter: a non-matching filter is ignored.
    const both = await c.persons.list({
      filters: [Filter.eq('email', 'nobody@example.invalid')],
      quickSearch: email,
    });
    expect(both.items.some((p) => p.email === email)).toBe(true);
    expect(await c.persons.count({ quickSearch: `zzz-no-such-person-${unique()}` })).toBe(0);

    // The spec says 400; live servers have answered 500 for an unknown field.
    await expect(c.persons.list({ filters: [Filter.eq('bogus_field', '1')] })).rejects.toSatisfy(
      (e) => isApiError(e) && (e.statusCode === 400 || e.statusCode === 500),
    );
  });

  it('rentals.createWithResult with and without tags/notify', async (ctx) => {
    const c = await client();
    const probe = await c.rentals.list({ perPage: 1 }).catch((e: unknown) => e);
    if (isApiError(probe) && probe.isFeatureInactive()) return ctx.skip('rental module not active');

    const ref = await tempObject(c, 'rcres');
    const user = await firstUserUuid();
    const input = (issueDate: string, dueDate: string) => ({
      title: `ts-int-rental-result-${unique()}`,
      renter: { type: 'plain' as const, value: 'Integration Tester' },
      references: [{ type: 'asset' as const, uuid: ref }],
      issueDate,
      dueDate,
      comment: 'integration',
      responsibleUserUuid: user,
    });

    const res = await c.rentals.createWithResult(input('2099-01-01', '2099-01-05'));
    cleanup(() => c.rentals.delete(res.uuid));
    expect(res.uuid).not.toBe('');
    expect(res.skippedObjectUuids).toEqual([]);
    expect((await c.rentals.get(res.uuid)).uuid).toBe(res.uuid);

    // An overlapping case may report the object as skipped (or be rejected with 400).
    try {
      const second = await c.rentals.createWithResult(input('2099-01-01', '2099-01-05'));
      cleanup(() => c.rentals.delete(second.uuid));
      console.info(`overlapping rental: ${second.uuid} skipped=${second.skippedObjectUuids}`);
    } catch (err) {
      if (!isApiError(err) || err.statusCode !== 400) throw err;
      console.info(`overlapping rental rejected: ${err.body}`);
    }

    const tag = `ts-tag-${unique()}`;
    const tagged = await orSkipIfNotDeployed(ctx, 'rentals.createWithResult with tags/notify', () =>
      c.rentals.createWithResult({
        ...input('2099-03-01', '2099-03-05'),
        tags: [tag],
        notify: true,
      }),
    );
    cleanup(() => c.rentals.delete(tagged.uuid));
    const got = await c.rentals.get(tagged.uuid);
    expect(got.tags).toEqual([tag]);
    expect(got.notify).toBe(true);

    // Update: omitted tags keep the stored tags; [] clears them; notify=false sticks.
    const base = input('2099-03-01', '2099-03-05');
    const upd = (extra: { tags?: string[]; notify?: boolean }) => ({
      title: base.title,
      renter: base.renter,
      references: base.references,
      issueDate: base.issueDate,
      dueDate: base.dueDate,
      comment: base.comment,
      responsibleUserUuid: base.responsibleUserUuid,
      ...extra,
    });
    await c.rentals.update(tagged.uuid, upd({}));
    expect((await c.rentals.get(tagged.uuid)).tags).toEqual([tag]);
    await c.rentals.update(tagged.uuid, upd({ tags: [], notify: false }));
    const cleared = await c.rentals.get(tagged.uuid);
    expect(cleared.tags).toEqual([]);
    expect(cleared.notify).toBe(false);
  });

  it('field definitions decode the new fields', async () => {
    const c = await client();
    const defs = await c.fieldDefinitions.list('asset');
    expect(defs.length).toBeGreaterThan(0);
    const meta = defs.filter((d) => d.isMetaField).length;
    for (const d of defs) {
      if (d.fieldType.name === FieldTypeName.MultiSelect && d.defaultValue != null) {
        expect(defaultValueStrings(d)).toBeDefined();
      }
    }
    console.info(
      `${defs.length} definitions: is_meta_field=${meta} ` +
        `MULTI_SELECT=${defs.filter((d) => d.fieldType.name === FieldTypeName.MultiSelect).length} ` +
        `CATEGORY=${defs.filter((d) => d.fieldType.name === FieldTypeName.Category).length}`,
    );
  });

  it('deprecated endpoints still work', async () => {
    const c = await client();
    const obj = await tempObject(c, 'dep');
    await c.objects.history(obj);
    await c.tasks.list();
    await c.users.list();
  });
});
