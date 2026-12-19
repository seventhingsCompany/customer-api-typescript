import { arr, num, str, type Wire } from './wire.js';

/** An object category (see `categories.list`). */
export interface Category {
  uuid: string;
  id: number;
  name: string;
  position: number;
}

/** A page of categories. `total` counts all categories, not only this page. */
export interface CategoryListResponse {
  items: Category[];
  page: number;
  perPage: number;
  total: number;
}

/** @internal */
export function categoryListFromApi(w: Wire): CategoryListResponse {
  return {
    items: arr(w.items, (c) => ({
      uuid: str(c.uuid),
      id: num(c.id),
      name: str(c.name),
      position: num(c.position),
    })),
    page: num(w.page),
    perPage: num(w.per_page),
    total: num(w.total),
  };
}
