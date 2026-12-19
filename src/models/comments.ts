import { arr, num, obj, str, strOrNull, type Wire } from './wire.js';

/** Author or resolver of an object comment. */
export interface CommentUser {
  uuid: string;
  /** Null when the user no longer exists. */
  name: string | null;
}

/** Who resolved a comment and when. */
export interface CommentResolution {
  /** Resolution time (RFC 3339, UTC). */
  at: string;
  by: CommentUser;
}

/** A comment on an object. */
export interface ObjectComment {
  uuid: string;
  text: string;
  /** Time the comment was written (RFC 3339, UTC). */
  writtenAt: string;
  author: CommentUser;
  /** Null while the comment is open. */
  resolution: CommentResolution | null;
}

/** Request body for writing a comment. `text` must not be empty. */
export interface ObjectCommentInput {
  text: string;
}

/** A page of object comments. */
export interface ObjectCommentListResponse {
  items: ObjectComment[];
  page: number;
  perPage: number;
  total: number;
}

const commentUser = (v: unknown): CommentUser => {
  const w = obj(v) ?? {};
  return { uuid: str(w.uuid), name: strOrNull(w.name) };
};

/** @internal */
export function objectCommentFromApi(w: Wire): ObjectComment {
  const res = obj(w.resolution);
  return {
    uuid: str(w.uuid),
    text: str(w.text),
    writtenAt: str(w.written_at),
    author: commentUser(w.author),
    resolution: res ? { at: str(res.at), by: commentUser(res.by) } : null,
  };
}

/** @internal */
export function objectCommentListFromApi(w: Wire): ObjectCommentListResponse {
  return {
    items: arr(w.items, objectCommentFromApi),
    page: num(w.page),
    perPage: num(w.per_page),
    total: num(w.total),
  };
}
