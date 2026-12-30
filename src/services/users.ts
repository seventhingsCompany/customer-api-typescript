import { paginate } from '../helpers.js';
import type { RequestOptions } from '../http.js';
import {
  userFromApi,
  userListFromApi,
  type User,
  type UserListOptions,
  type UserListResponse,
} from '../models/users.js';
import type { Wire } from '../models/wire.js';
import { encodeFilters, encodeParams } from '../query.js';
import { Service, seg } from './base.js';

/** Login users (read-only). */
export class UsersService extends Service {
  /**
   * Lists one page.
   *
   * @deprecated The API deprecated `GET /users`. Use {@link listPaged}, which
   * adds filtering and more sort fields. Filters set on `opts` are not sent
   * usefully to this endpoint.
   */
  list(opts?: UserListOptions, options?: RequestOptions): Promise<UserListResponse> {
    return this.#fetch('users', opts, options);
  }

  /**
   * Lists one page of users. Supports `page`, `perPage`, `sortBy` (id, email,
   * firstname, lastname), `order` and `filters` on firstname, lastname,
   * display_name and email (e.g. `Filter.like('lastname', 'Miller')`); any other
   * filter field is refused with 400. Without options the first page is returned.
   */
  listPaged(opts?: UserListOptions, options?: RequestOptions): Promise<UserListResponse> {
    return this.#fetch('user-list', opts, options);
  }

  async #fetch(
    path: string,
    opts: UserListOptions | undefined,
    options: RequestOptions | undefined,
  ): Promise<UserListResponse> {
    const query = [
      encodeParams({
        page: opts?.page,
        per_page: opts?.perPage,
        sort_by: opts?.sortBy,
        order: opts?.order,
      }),
      ...encodeFilters(opts?.filters),
    ]
      .filter(Boolean)
      .join('&');
    const w = await this.http.json<Wire>({ method: 'GET', path, query }, options);
    return userListFromApi(w ?? {});
  }

  /** Iterates every user across all pages. `opts.page` is ignored; `opts.perPage` defaults to 100. */
  all(opts?: UserListOptions, options?: RequestOptions): AsyncGenerator<User, void, undefined> {
    return paginate(opts?.perPage, async (page, perPage) => {
      const res = await this.#fetch('user-list', { ...opts, page, perPage }, options);
      return res.items;
    });
  }

  async get(uuid: string, options?: RequestOptions): Promise<User> {
    const w = await this.http.json<Wire>({ method: 'GET', path: `user/${seg(uuid)}` }, options);
    return userFromApi(w ?? {});
  }

  /** Looks up a user by numeric ID. */
  async getById(id: number, options?: RequestOptions): Promise<User> {
    const w = await this.http.json<Wire>({ method: 'GET', path: `user/by-id/${seg(id)}` }, options);
    return userFromApi(w ?? {});
  }
}
