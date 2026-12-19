import type { RequestOptions } from '../http.js';
import { categoryListFromApi, type CategoryListResponse } from '../models/categories.js';
import type { PageOptions } from '../models/list.js';
import type { Wire } from '../models/wire.js';
import { encodePageOptions } from '../query.js';
import { Service } from './base.js';

/** Object categories (read-only). */
export class CategoriesService extends Service {
  /** Lists one page of categories. Without options the first page with the API default size is returned. */
  async list(opts?: PageOptions, options?: RequestOptions): Promise<CategoryListResponse> {
    const w = await this.http.json<Wire>(
      { method: 'GET', path: 'categories', query: encodePageOptions(opts) },
      options,
    );
    return categoryListFromApi(w ?? {});
  }
}
