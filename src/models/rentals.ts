import {
  attachmentFileFromApi,
  timeIntervalFromApi,
  type AttachmentFile,
  type TimeInterval,
} from './tasks.js';
import { RentalCaseRenterRequiredError } from '../errors.js';
import { arr, bool, num, obj, str, strArr, strOrNull, type Wire } from './wire.js';

export const RentalCaseStatus = {
  Requested: 'requested',
  Confirmed: 'confirmed',
  Borrowed: 'borrowed',
  Rejected: 'rejected',
  Completed: 'completed',
  ReturnOverdue: 'return_overdue',
  PickupOverdue: 'pickup_overdue',
} as const;
export type RentalCaseStatus = (typeof RentalCaseStatus)[keyof typeof RentalCaseStatus];

export const RentalCaseReferenceType = {
  Asset: 'asset',
} as const;
export type RentalCaseReferenceType =
  (typeof RentalCaseReferenceType)[keyof typeof RentalCaseReferenceType];

export const RenterType = {
  /** Free-text renter name. */
  Plain: 'plain',
  /** Renter identified by user UUID. */
  User: 'user',
} as const;
export type RenterType = (typeof RenterType)[keyof typeof RenterType];

export interface RentalCaseRenter {
  type: RenterType;
  value: string;
}

/** A rental case's link to an object, as returned by the API. */
export interface RentalCaseReference {
  type: RentalCaseReferenceType;
  uuid: string;
  name: string;
  id: number;
  /** Whether the authenticated user may open the referenced entity. Read-only; false when the server omits it. */
  mayOpen: boolean;
}

/** A rental case's link to an object, as sent to the API. */
export interface RentalCaseReferenceInput {
  type: RentalCaseReferenceType;
  uuid: string;
}

export interface RentalCase {
  uuid: string;
  status: RentalCaseStatus;
  title: string;
  renter: RentalCaseRenter | null;
  references: RentalCaseReference[];
  /** Whether whole days (UTC) are reserved. Rental cases from before times existed are full-day. */
  isFullDay: boolean;
  /** Pickup time (RFC 3339, UTC); null for a full-day rental case. */
  issueAt: string | null;
  /** Exclusive return time (RFC 3339, UTC); null for a full-day rental case. */
  dueAt: string | null;
  issueDate: string | null;
  issueDateReminder: TimeInterval | null;
  dueDate: string | null;
  dueDateReminder: TimeInterval | null;
  comment: string | null;
  responsibleUserUuid: string | null;
  author: string | null;
  attachments: AttachmentFile[];
  /** Free-form labels. Empty when the server sends none. */
  tags: string[];
  /** Whether notifications are sent for this rental case. */
  notify: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Request body for creating a rental case, or the complete replacement state
 * for updating one (PUT, not a partial patch: omitted values may be cleared).
 */
export interface CreateRentalCase {
  /**
   * `true` reserves whole days (UTC) from `issueDate` to `dueDate`; `false`
   * reserves from `issueAt` to `dueAt`. Omit to let `issueAt` and `dueAt`
   * decide: with both the case has times; without them a new case is full-day
   * and an update keeps the stored kind, moving its times to the given dates.
   */
  isFullDay?: boolean | undefined;
  /** Pickup time (RFC 3339, any offset; stored as UTC). Required for a case with times. */
  issueAt?: string | undefined;
  /** Exclusive return time (RFC 3339). Required for a case with times. */
  dueAt?: string | undefined;
  title: string;
  /**
   * Required by the SDK: the API description marks it optional, but the server
   * rejects null and fails when it is omitted. A missing renter throws
   * {@link RentalCaseRenterRequiredError} before any request is sent.
   */
  renter: RentalCaseRenter;
  references?: RentalCaseReferenceInput[] | undefined;
  /** `YYYY-MM-DD`. Derived from `issueAt` for a case with times. */
  issueDate: string;
  issueDateReminder?: TimeInterval | undefined;
  /** `YYYY-MM-DD`. Derived from `dueAt` for a case with times. */
  dueDate: string;
  dueDateReminder?: TimeInterval | undefined;
  comment?: string | undefined;
  responsibleUserUuid: string;
  /** File UUIDs. */
  attachments?: string[] | undefined;
  /** Free-form labels (1..64 characters each). Omitted when undefined or empty. */
  tags?: string[] | undefined;
  /** Whether notifications are sent. Omitted when undefined. */
  notify?: boolean | undefined;
}

/** Outcome of `rentals.createWithResult`. */
export interface RentalCaseCreateResult {
  /** UUID of the new rental case (Location-UUID header). */
  uuid: string;
  /**
   * Referenced objects that were not reservable and therefore not added to
   * the rental case. Empty (never undefined) when the server sent no body or
   * nothing was skipped.
   */
  skippedObjectUuids: string[];
}

/**
 * Request body for updating a rental case (PUT). Same as {@link CreateRentalCase}
 * except for `tags`: undefined or null is omitted (the API keeps the stored
 * tags; `null` is never sent, since servers that predate tags reject the key),
 * `[]` is sent and clears them. `notify` is omitted when undefined.
 */
export interface UpdateRentalCase extends Omit<CreateRentalCase, 'tags'> {
  tags?: string[] | null | undefined;
  /**
   * Moves the case to another status; undefined is omitted and keeps the stored
   * one. The server allows only certain transitions (e.g. `borrowed` after
   * `confirmed`) and answers others with 400.
   */
  status?: RentalCaseStatus | undefined;
}

/** @internal */
export function rentalCaseFromApi(w: Wire): RentalCase {
  const renter = obj(w.renter);
  return {
    uuid: str(w.uuid),
    status: w.status,
    title: str(w.title),
    renter: renter ? { type: renter.type, value: str(renter.value) } : null,
    references: arr(w.references, (r) => ({
      type: r.type,
      uuid: str(r.uuid),
      name: str(r.name),
      id: num(r.id),
      mayOpen: bool(r.may_open),
    })),
    isFullDay: bool(w.is_full_day),
    issueAt: strOrNull(w.issue_at),
    dueAt: strOrNull(w.due_at),
    issueDate: strOrNull(w.issue_date),
    issueDateReminder: timeIntervalFromApi(w.issue_date_reminder),
    dueDate: strOrNull(w.due_date),
    dueDateReminder: timeIntervalFromApi(w.due_date_reminder),
    comment: strOrNull(w.comment),
    responsibleUserUuid: strOrNull(w.responsible_user_uuid),
    author: strOrNull(w.author),
    attachments: arr(w.attachments, attachmentFileFromApi),
    tags: strArr(w.tags),
    notify: bool(w.notify),
    createdAt: str(w.created_at),
    updatedAt: str(w.updated_at),
  };
}

/** @internal Throws RentalCaseRenterRequiredError when the renter is missing. */
export function rentalCaseToApi(r: CreateRentalCase | UpdateRentalCase, update = false): Wire {
  if (!r.renter) throw new RentalCaseRenterRequiredError();
  const body: Wire = {
    title: r.title,
    renter: r.renter,
    references: r.references ?? [],
    issue_date: r.issueDate,
    due_date: r.dueDate,
    comment: r.comment ?? '',
    responsible_user_uuid: r.responsibleUserUuid,
    attachments: r.attachments ?? [],
  };
  if (r.isFullDay !== undefined) body.is_full_day = r.isFullDay;
  if (r.issueAt !== undefined) body.issue_at = r.issueAt;
  if (r.dueAt !== undefined) body.due_at = r.dueAt;
  if (r.issueDateReminder) body.issue_date_reminder = r.issueDateReminder;
  if (r.dueDateReminder) body.due_date_reminder = r.dueDateReminder;
  if (update) {
    if (r.tags != null) body.tags = r.tags;
    if ('status' in r && r.status !== undefined) body.status = r.status;
  } else if (r.tags?.length) body.tags = r.tags;
  if (r.notify !== undefined) body.notify = r.notify;
  return body;
}

/** @internal Never throws: the rental case exists once the 201 arrived, so an unreadable body yields an empty list. */
export function skippedObjectUuidsFromBody(parse: () => unknown): string[] {
  try {
    const w = obj(parse());
    return w ? strArr(w.skipped_object_uuids) : [];
  } catch {
    return [];
  }
}
