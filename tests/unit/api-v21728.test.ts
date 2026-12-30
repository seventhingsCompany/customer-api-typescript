import { describe, expect, it } from 'vitest';
import {
  ApiError,
  FieldTypeName,
  Filter,
  RentalCaseRenterRequiredError,
  SortDirection,
  SortOrder,
  UserSortBy,
  defaultValueStrings,
  type CreateRentalCase,
  type FieldDefinition,
} from '../../src/index.js';
import { created, error, json, ok, setup } from './mock.js';

const TASK = {
  uuid: 't-1',
  title: 'Check',
  status: 'open',
  deadline: null,
  assignees: [],
  author: 'u',
  references: [{ type: 'asset', uuid: 'o', name: 'L', id: 1, status: 'open', may_open: true }],
  reminders: [],
  recurring_schedule: null,
  comment: null,
  attachments: [],
  tags: ['a', 'B'],
  created_at: 'c',
  updated_at: 'u',
};

const RENTAL_INPUT: CreateRentalCase = {
  title: 'Loan',
  renter: { type: 'plain', value: 'Bob' },
  references: [{ type: 'asset', uuid: 'o' }],
  issueDate: '2025-01-01',
  dueDate: '2025-02-01',
  responsibleUserUuid: 'u',
};

describe('categories', () => {
  it('list maps the page and encodes PageOptions', async () => {
    const { client, last } = setup(() =>
      json({
        items: [{ uuid: 'c1', id: 7, name: 'IT', position: 2 }],
        page: 2,
        per_page: 10,
        total: 11,
      }),
    );
    const res = await client.categories.list({ page: 2, perPage: 10 });
    expect(last().method).toBe('GET');
    expect(last().path).toBe('categories');
    expect(last().query).toBe('page=2&per_page=10');
    expect(res).toEqual({
      items: [{ uuid: 'c1', id: 7, name: 'IT', position: 2 }],
      page: 2,
      perPage: 10,
      total: 11,
    });
  });

  it('list without options sends no query and tolerates an empty body', async () => {
    const { client, last } = setup(() => json({}));
    expect(await client.categories.list()).toEqual({ items: [], page: 0, perPage: 0, total: 0 });
    expect(last().query).toBe('');
  });

  it('surfaces 404 as ApiError', async () => {
    const { client } = setup(() => error(404));
    await expect(client.categories.list()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('object comments', () => {
  const COMMENT = {
    uuid: 'k1',
    text: 'Jams',
    written_at: '2026-01-01T00:00:00Z',
    author: { uuid: 'u1', name: null },
    resolution: { at: '2026-01-02T00:00:00Z', by: { uuid: 'u2', name: 'Bob' } },
  };

  it('commentsList maps open and resolved comments', async () => {
    const { client, last } = setup(() =>
      json({
        items: [
          COMMENT,
          { ...COMMENT, uuid: 'k2', author: { uuid: 'u1', name: 'Ann' }, resolution: null },
        ],
        page: 1,
        per_page: 50,
        total: 2,
      }),
    );
    const res = await client.objects.commentsList('o/1', { perPage: 50 });
    expect(last().path).toBe('object/o%2F1/comments');
    expect(last().query).toBe('per_page=50');
    expect(res.total).toBe(2);
    expect(res.perPage).toBe(50);
    expect(res.items[0]).toEqual({
      uuid: 'k1',
      text: 'Jams',
      writtenAt: '2026-01-01T00:00:00Z',
      author: { uuid: 'u1', name: null },
      resolution: { at: '2026-01-02T00:00:00Z', by: { uuid: 'u2', name: 'Bob' } },
    });
    expect(res.items[1]?.resolution).toBeNull();
    expect(res.items[1]?.author.name).toBe('Ann');
  });

  it('commentCreate posts the text and prefers Location-UUID', async () => {
    const { client, last } = setup(() =>
      created('/object/o/comments/from-location', { 'Location-UUID': 'k-9' }),
    );
    expect(await client.objects.commentCreate('o', { text: 'Hi' })).toBe('k-9');
    expect(last().method).toBe('POST');
    expect(last().path).toBe('object/o/comments');
    expect(last().json()).toEqual({ text: 'Hi' });
  });

  it('commentCreate falls back to Location', async () => {
    const { client } = setup(() => created('/object/o/comments/k-8'));
    expect(await client.objects.commentCreate('o', { text: 'Hi' })).toBe('k-8');
  });

  it('commentCreate fails without any location header', async () => {
    const { client } = setup(() => ok(201));
    await expect(client.objects.commentCreate('o', { text: 'Hi' })).rejects.toThrow(/Location/);
  });

  it('delete, resolve and reopen use the right verbs and paths', async () => {
    const { client, calls } = setup(() => ok());
    await client.objects.commentDelete('o', 'k/1');
    await client.objects.commentResolve('o', 'k/1');
    await client.objects.commentReopen('o', 'k/1');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'DELETE object/o/comments/k%2F1',
      'PUT object/o/comments/k%2F1/resolution',
      'DELETE object/o/comments/k%2F1/resolution',
    ]);
    expect(calls[1]?.body).toBeUndefined();
  });

  it('surfaces 400 on empty text', async () => {
    const { client } = setup(() => error(400));
    await expect(client.objects.commentCreate('o', { text: '' })).rejects.toBeInstanceOf(ApiError);
  });
});

describe('objects.pagedHistory', () => {
  it('maps hasMore and keeps raw entries', async () => {
    const raw = { type: 'asset', date: 'd' };
    const { client, last } = setup(() =>
      json({ items: [raw], page: 2, per_page: 1, has_more: true }),
    );
    const res = await client.objects.pagedHistory('o/1', { page: 2, perPage: 1 });
    expect(last().path).toBe('object/o%2F1/paged-history');
    expect(last().query).toBe('page=2&per_page=1');
    expect(res).toEqual({ items: [raw], page: 2, perPage: 1, hasMore: true });
  });

  it('defaults hasMore to false and sends no query without options', async () => {
    const { client, last } = setup(() => json({ items: [], page: 1, per_page: 50 }));
    expect((await client.objects.pagedHistory('o')).hasMore).toBe(false);
    expect(last().query).toBe('');
  });

  it('deprecated history still hits /history', async () => {
    const { client, last } = setup(() => json({ items: [], page: 1, per_page: 50, total: 0 }));
    await client.objects.history('o');
    expect(last().path).toBe('object/o/history');
  });
});

describe('tasks.listPaged', () => {
  it('lowercases sort, encodes filters and maps the response', async () => {
    const { client, last } = setup(() =>
      json({
        items: [TASK],
        page: 1,
        per_page: 5,
        total: 1,
        sort: { deadline: 'desc', title: 'asc' },
      }),
    );
    const res = await client.tasks.listPaged({
      page: 1,
      perPage: 5,
      sort: [
        ['deadline', SortDirection.Desc],
        ['title', 'asc' as SortDirection],
      ],
      filters: [Filter.in('tags', 'Summer festival', 'x'), Filter.eq('status', 'open')],
    });
    expect(last().path).toBe('task-management/task-list');
    expect(last().query).toBe(
      'page=1&per_page=5&sort[deadline]=desc&sort[title]=asc' +
        '&filter[tags][in][]=Summer%20festival&filter[tags][in][]=x&filter[status][eq]=open',
    );
    expect(res.sort).toEqual({ deadline: 'desc', title: 'asc' });
    expect(res.total).toBe(1);
    expect(res.items[0]?.tags).toEqual(['a', 'B']);
    expect(res.items[0]?.references[0]?.mayOpen).toBe(true);
  });

  it.each([[[]], [{}], [null], [undefined]])('decodes sort %j as an empty object', async (sort) => {
    const { client } = setup(() => json({ items: [], page: 1, per_page: 1, total: 0, sort }));
    expect((await client.tasks.listPaged()).sort).toEqual({});
  });

  it('sends no query without options', async () => {
    const { client, last } = setup(() => json({ items: [] }));
    await client.tasks.listPaged();
    expect(last().query).toBe('');
  });

  it('does not lowercase sort on other endpoints', async () => {
    const { client, last } = setup(() => json({ items: [] }));
    await client.objects.list({ sort: { name: SortDirection.Asc } });
    expect(last().query).toBe('sort[name]=ASC');
  });

  it('deprecated list still hits /tasks', async () => {
    const { client, last } = setup(() => json([]));
    await client.tasks.list();
    expect(last().path).toBe('task-management/tasks');
  });
});

describe('task tags', () => {
  it('decodes missing tags as an empty array', async () => {
    const noTags: Record<string, unknown> = { ...TASK };
    delete noTags.tags;
    const { client } = setup(() => json(noTags));
    expect((await client.tasks.get('t-1')).tags).toEqual([]);
  });

  it('create sends tags when set and omits them otherwise', async () => {
    const { client, last } = setup(() => created('/task-management/task/t-9'));
    await client.tasks.create({ title: 'T', tags: ['a', 'b'] });
    expect(last().json()).toMatchObject({ tags: ['a', 'b'] });
    await client.tasks.create({ title: 'T' });
    expect(last().json()).not.toHaveProperty('tags');
    await client.tasks.create({ title: 'T', tags: [] });
    expect(last().json()).not.toHaveProperty('tags');
  });

  it('update omits undefined/null tags and sends [] / values as given', async () => {
    const { client, last } = setup(() => ok());
    await client.tasks.update('t', { title: 'T' });
    expect(last().json()).not.toHaveProperty('tags');
    await client.tasks.update('t', { title: 'T', tags: null });
    expect(last().json()).not.toHaveProperty('tags');
    await client.tasks.update('t', { title: 'T', tags: [] });
    expect(last().json()).toHaveProperty('tags', []);
    await client.tasks.update('t', { title: 'T', tags: ['x'] });
    expect(last().json()).toHaveProperty('tags', ['x']);
  });
});

describe('users.listPaged', () => {
  const page = { items: [], page: 1, per_page: 2, total: 0, sort_by: 'lastname', order: 'asc' };

  it('hits /user-list with sort, order and filters', async () => {
    const { client, last } = setup(() => json(page));
    const res = await client.users.listPaged({
      page: 1,
      perPage: 2,
      sortBy: UserSortBy.Lastname,
      order: SortOrder.Asc,
      filters: [Filter.like('lastname', 'Miller'), Filter.eq('email', 'a@b.c')],
    });
    expect(last().path).toBe('user-list');
    expect(last().query).toBe(
      'page=1&per_page=2&sort_by=lastname&order=asc&filter[lastname][like][]=Miller&filter[email][eq]=a%40b.c',
    );
    expect(res.sortBy).toBe('lastname');
    expect(UserSortBy.Firstname).toBe('firstname');
  });

  it('works without options', async () => {
    const { client, last } = setup(() => json(page));
    await client.users.listPaged();
    expect(last().query).toBe('');
  });

  it('deprecated list still hits /users, all() uses /user-list', async () => {
    const { client, calls } = setup(() => json(page));
    await client.users.list();
    for await (const _ of client.users.all()) void _;
    expect(calls.map((c) => c.path)).toEqual(['users', 'user-list']);
  });
});

describe('persons filters and quick search', () => {
  it('list encodes filters and quick_search after paging', async () => {
    const { client, last } = setup(() => json({ items: [], page: 1, per_page: 5, total: 0 }));
    await client.persons.list({
      perPage: 5,
      sortBy: 'email',
      filters: [Filter.like('email', '@example.com')],
      quickSearch: 'Max Miller',
    });
    expect(last().path).toBe('persons');
    expect(last().query).toBe(
      'per_page=5&sort[email]=ASC&filter[email][like][]=%40example.com&quick_search=Max%20Miller',
    );
  });

  it('count passes filters and quick_search', async () => {
    const { client, last } = setup(() => json({ count: 3 }));
    expect(await client.persons.count({ quickSearch: 'zz', filters: [Filter.eq('a', 1)] })).toBe(3);
    expect(last().path).toBe('persons/count');
    expect(last().query).toBe('filter[a][eq]=1&quick_search=zz');
  });

  it('plain options are unchanged', async () => {
    const { client, last } = setup(() => json({ items: [] }));
    await client.persons.list({ page: 2 });
    expect(last().query).toBe('page=2');
  });
});

describe('files.listPaged', () => {
  const FILE = { uuid: 'f', name: 'a.txt', type: 'text/plain', size: 1, creator_id: 1 };

  it('encodes paging and filters and never sends sort', async () => {
    const { client, last } = setup(() => json({ items: [FILE], page: 2, per_page: 1, total: 5 }));
    const res = await client.files.listPaged({
      page: 2,
      perPage: 1,
      sort: { name: SortDirection.Asc },
      filters: [Filter.like('name', 'invoice'), Filter.eq('type', 'application/pdf')],
    });
    expect(last().path).toBe('files');
    expect(last().query).toBe(
      'page=2&per_page=1&filter[name][like][]=invoice&filter[type][eq]=application%2Fpdf',
    );
    expect(res.total).toBe(5);
    expect(res.page).toBe(2);
    expect(res.items[0]?.uuid).toBe('f');
  });

  it('sends no query without options and does not mutate the caller options', async () => {
    const { client, last } = setup(() => json({ items: [] }));
    await client.files.listPaged();
    expect(last().query).toBe('');
    const opts = { sort: { name: SortDirection.Asc } };
    await client.files.listPaged(opts);
    expect(opts.sort).toEqual({ name: 'ASC' });
  });

  it('list keeps sending no query', async () => {
    const { client, last } = setup(() => json({ items: [FILE] }));
    expect(await client.files.list()).toHaveLength(1);
    expect(last().query).toBe('');
  });
});

describe('rentals', () => {
  it('createWithResult returns the uuid and skipped objects', async () => {
    const { client, last } = setup(
      () =>
        new Response(JSON.stringify({ skipped_object_uuids: ['o1', 'o2'] }), {
          status: 201,
          headers: {
            'Content-Type': 'application/json',
            'Location-UUID': 'r-9',
            Location: '/rental-management/rental-case/ignored',
          },
        }),
    );
    expect(await client.rentals.createWithResult(RENTAL_INPUT)).toEqual({
      uuid: 'r-9',
      skippedObjectUuids: ['o1', 'o2'],
    });
    expect(last().path).toBe('rental-management/rental-case');
  });

  it('createWithResult yields [] for an empty body and falls back to Location', async () => {
    const { client } = setup(() => created('/rental-management/rental-case/r-8'));
    expect(await client.rentals.createWithResult(RENTAL_INPUT)).toEqual({
      uuid: 'r-8',
      skippedObjectUuids: [],
    });
  });

  it.each([
    ['unreadable JSON', 'not json'],
    ['a body without the field', '{}'],
    ['a null field', '{"skipped_object_uuids":null}'],
    ['a non-object body', '[1]'],
    ['a whitespace body', '  \n'],
  ])('createWithResult yields [] for %s', async (_, body) => {
    const { client } = setup(
      () => new Response(body, { status: 201, headers: { 'Location-UUID': 'r-7' } }),
    );
    const res = await client.rentals.createWithResult(RENTAL_INPUT);
    expect(res).toEqual({ uuid: 'r-7', skippedObjectUuids: [] });
  });

  it('create keeps returning only the uuid', async () => {
    const { client } = setup(
      () =>
        new Response('{"skipped_object_uuids":["x"]}', {
          status: 201,
          headers: { 'Location-UUID': 'r-6' },
        }),
    );
    expect(await client.rentals.create(RENTAL_INPUT)).toBe('r-6');
  });

  it('createWithResult requires a renter before sending', async () => {
    const { client, calls } = setup();
    await expect(
      client.rentals.createWithResult({ ...RENTAL_INPUT, renter: undefined } as never),
    ).rejects.toBeInstanceOf(RentalCaseRenterRequiredError);
    expect(calls).toHaveLength(0);
  });

  it('createWithResult propagates API errors', async () => {
    const { client } = setup(() => error(400));
    await expect(client.rentals.createWithResult(RENTAL_INPUT)).rejects.toBeInstanceOf(ApiError);
  });

  it('create sends tags and notify only when set', async () => {
    const { client, last } = setup(() => created('/x/r-1'));
    await client.rentals.create({ ...RENTAL_INPUT, tags: ['t'], notify: false });
    expect(last().json()).toMatchObject({ tags: ['t'], notify: false });
    await client.rentals.create(RENTAL_INPUT);
    expect(last().json()).not.toHaveProperty('tags');
    expect(last().json()).not.toHaveProperty('notify');
    await client.rentals.create({ ...RENTAL_INPUT, tags: [] });
    expect(last().json()).not.toHaveProperty('tags');
  });

  it('update omits undefined/null tags and unset notify, sends [] and values', async () => {
    const { client, last } = setup(() => ok());
    await client.rentals.update('r', RENTAL_INPUT);
    expect(last().json()).not.toHaveProperty('tags');
    expect(last().json()).not.toHaveProperty('notify');
    await client.rentals.update('r', { ...RENTAL_INPUT, tags: null });
    expect(last().json()).not.toHaveProperty('tags');
    await client.rentals.update('r', { ...RENTAL_INPUT, tags: [] });
    expect(last().json()).toHaveProperty('tags', []);
    await client.rentals.update('r', { ...RENTAL_INPUT, tags: ['t'], notify: false });
    expect(last().json()).toMatchObject({ tags: ['t'], notify: false });
  });

  it('decodes tags, notify and mayOpen with zero-value fallbacks', async () => {
    const base = {
      uuid: 'r',
      references: [{ type: 'asset', uuid: 'o', name: 'D', id: 2, may_open: true }],
    };
    const { client } = setup((req) =>
      json(req.path.endsWith('/a') ? { ...base, tags: ['x'], notify: true } : base),
    );
    const a = await client.rentals.get('a');
    expect(a.tags).toEqual(['x']);
    expect(a.notify).toBe(true);
    expect(a.references[0]?.mayOpen).toBe(true);
    const b = await client.rentals.get('b');
    expect(b.tags).toEqual([]);
    expect(b.notify).toBe(false);
  });
});

describe('field definitions', () => {
  const wire = (extra: Record<string, unknown>) => ({
    uuid: 'd',
    field_key: 'k',
    field_type: { name: 'MULTI_SELECT', constraints: [] },
    label: 'K',
    attributes: [],
    comment: null,
    default_value: null,
    possible_values: ['a', 'b'],
    ...extra,
  });

  it('exposes the new field type names', () => {
    expect(FieldTypeName.Category).toBe('CATEGORY');
    expect(FieldTypeName.MultiSelect).toBe('MULTI_SELECT');
  });

  it('maps isMetaField and a string-list default', async () => {
    const { client } = setup(() =>
      json([
        wire({ is_meta_field: true, default_value: ['a', 'b'] }),
        wire({ field_type: { name: 'CATEGORY' } }),
      ]),
    );
    const [multi, cat] = (await client.fieldDefinitions.list('asset')) as [
      FieldDefinition,
      FieldDefinition,
    ];
    expect(multi.isMetaField).toBe(true);
    expect(multi.fieldType.name).toBe('MULTI_SELECT');
    expect(multi.defaultValue).toEqual(['a', 'b']);
    expect(defaultValueStrings(multi)).toEqual(['a', 'b']);
    expect(cat.isMetaField).toBe(false);
    expect(cat.fieldType.name).toBe('CATEGORY');
  });

  it('defaultValueStrings rejects non-string-list defaults', () => {
    const d = (defaultValue: unknown) => defaultValueStrings({ defaultValue });
    expect(d('x')).toBeUndefined();
    expect(d(null)).toBeUndefined();
    expect(d([1])).toBeUndefined();
    expect(d(['a', 1])).toBeUndefined();
    expect(d([])).toEqual([]);
  });

  it('create sends a string-list default and never isMetaField', async () => {
    const { client, last } = setup(() => created('/asset-tracking/asset/field-definition/d-1'));
    await client.fieldDefinitions.create('asset', {
      fieldType: { name: FieldTypeName.MultiSelect },
      label: 'Tags',
      defaultValue: ['a'],
      possibleValues: ['a', 'b'],
    });
    const body = last().json() as Record<string, unknown>;
    expect(body.default_value).toEqual(['a']);
    expect(body).not.toHaveProperty('is_meta_field');
  });
});
