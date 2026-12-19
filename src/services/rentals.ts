import { paginate, uuidFromLocationUuid } from '../helpers.js';
import type { RequestOptions } from '../http.js';
import {
  historyEntryMapper,
  type HistoryResponse,
  type RentalCaseHistoryEntry,
} from '../models/history.js';
import type { HistoryListOptions, ListOptions } from '../models/list.js';
import {
  rentalCaseFromApi,
  rentalCaseToApi,
  skippedObjectUuidsFromBody,
  type CreateRentalCase,
  type RentalCaseCreateResult,
  type RentalCase,
  type UpdateRentalCase,
} from '../models/rentals.js';
import type { Wire } from '../models/wire.js';
import { encodeListOptions } from '../query.js';
import { Service, seg } from './base.js';

const BASE = 'rental-management';
const rentalCaseHistoryEntry = historyEntryMapper('rental_case_uuid', 'rentalCaseUuid');

/**
 * Rental cases. Requires the rental module on the instance; otherwise calls
 * fail with an ApiError where `isFeatureInactive()` is true.
 */
export class RentalsService extends Service {
  /** Lists one page. */
  async list(opts?: ListOptions, options?: RequestOptions): Promise<RentalCase[]> {
    const w = await this.http.json<Wire>(
      { method: 'GET', path: `${BASE}/rental-cases`, query: encodeListOptions(opts) },
      options,
    );
    return ((w?.items ?? []) as Wire[]).map(rentalCaseFromApi);
  }

  /** Iterates every rental case across all pages. `opts.page` is ignored; `opts.perPage` defaults to 100. */
  all(opts?: ListOptions, options?: RequestOptions): AsyncGenerator<RentalCase, void, undefined> {
    return paginate(opts?.perPage, (page, perPage) =>
      this.list({ ...opts, page, perPage }, options),
    );
  }

  /**
   * Creates a rental case and returns its UUID. A missing renter throws
   * RentalCaseRenterRequiredError without sending a request.
   *
   * The API may skip referenced objects that are not reservable; this method
   * discards that information. Use {@link createWithResult} to learn which
   * objects were skipped.
   */
  async create(input: CreateRentalCase, options?: RequestOptions): Promise<string> {
    return (await this.createWithResult(input, options)).uuid;
  }

  /**
   * Creates a rental case and returns its UUID together with the UUIDs of
   * referenced objects the API skipped because they are not reservable (the 201
   * body may carry `skipped_object_uuids`). `skippedObjectUuids` is never
   * undefined: an empty or unreadable body yields `[]`. A missing renter throws
   * RentalCaseRenterRequiredError without sending a request.
   */
  async createWithResult(
    input: CreateRentalCase,
    options?: RequestOptions,
  ): Promise<RentalCaseCreateResult> {
    const res = await this.http.send(
      { method: 'POST', path: `${BASE}/rental-case`, body: rentalCaseToApi(input) },
      options,
    );
    const uuid = uuidFromLocationUuid(res.headers);
    return { uuid, skippedObjectUuids: skippedObjectUuidsFromBody(() => res.json()) };
  }

  async get(uuid: string, options?: RequestOptions): Promise<RentalCase> {
    const w = await this.http.json<Wire>(
      { method: 'GET', path: `${BASE}/rental-case/${seg(uuid)}` },
      options,
    );
    return rentalCaseFromApi(w ?? {});
  }

  /**
   * Replaces the rental case (PUT): send the complete state, not just the
   * changed fields; omitted values may be cleared. A missing renter throws
   * RentalCaseRenterRequiredError without sending a request.
   */
  async update(uuid: string, input: UpdateRentalCase, options?: RequestOptions): Promise<void> {
    await this.http.send(
      {
        method: 'PUT',
        path: `${BASE}/rental-case/${seg(uuid)}`,
        body: rentalCaseToApi(input, true),
      },
      options,
    );
  }

  async delete(uuid: string, options?: RequestOptions): Promise<void> {
    await this.http.send({ method: 'DELETE', path: `${BASE}/rental-case/${seg(uuid)}` }, options);
  }

  /** Recorded changes of the rental case, newest first. */
  history(
    uuid: string,
    opts?: HistoryListOptions,
    options?: RequestOptions,
  ): Promise<HistoryResponse<RentalCaseHistoryEntry>> {
    return this.fetchHistory(
      `${BASE}/rental-case/${seg(uuid)}/history`,
      rentalCaseHistoryEntry,
      opts,
      options,
    );
  }
}
