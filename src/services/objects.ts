import type { ResourceRecord } from '../fields.js';
import type { HttpClient, RequestOptions } from '../http.js';
import {
  fileAttachmentToApi,
  type AttachmentResult,
  type FileAttachment,
} from '../models/files.js';
import {
  objectCommentListFromApi,
  type ObjectCommentInput,
  type ObjectCommentListResponse,
} from '../models/comments.js';
import {
  pagedHistoryFromApi,
  type HistoryResponse,
  type ObjectHistoryEntry,
  type PagedHistoryResponse,
} from '../models/history.js';
import type { HistoryListOptions, PageOptions } from '../models/list.js';
import type { Wire } from '../models/wire.js';
import { encodeParams, encodePageOptions } from '../query.js';
import { uuidFromLocationUuid } from '../helpers.js';
import { seg } from './base.js';
import { ResourceService } from './resources.js';

const commentsPath = (objectUuid: string) => `object/${seg(objectUuid)}/comments`;
const commentPath = (objectUuid: string, commentUuid: string) =>
  `${commentsPath(objectUuid)}/${seg(commentUuid)}`;

/** Objects (assets). Fields are instance-defined; see `fieldDefinitions` for the `asset` template. */
export class ObjectsService extends ResourceService {
  constructor(http: HttpClient) {
    super(http, 'object', 'objects');
  }

  /** Looks up an object by its barcode value. */
  getByBarcode(barcode: string, options?: RequestOptions): Promise<ResourceRecord> {
    return this.http.json<ResourceRecord>(
      { method: 'GET', path: `object/by-barcode/${seg(barcode)}` },
      options,
    );
  }

  /** Updates the given fields; omitted fields are left unchanged. */
  async patch(uuid: string, fields: ResourceRecord, options?: RequestOptions): Promise<void> {
    await this.http.send({ method: 'PATCH', path: `object/${seg(uuid)}`, body: fields }, options);
  }

  async archive(uuid: string, options?: RequestOptions): Promise<void> {
    await this.http.send({ method: 'POST', path: `object/${seg(uuid)}/archive` }, options);
  }

  async unarchive(uuid: string, options?: RequestOptions): Promise<void> {
    await this.http.send({ method: 'POST', path: `object/${seg(uuid)}/unarchive` }, options);
  }

  /**
   * Attaches uploaded files to ATTACHMENT fields. Returns the raw result
   * because the API answers 207 Multi-Status when only some attachments succeed.
   */
  addFiles(
    uuid: string,
    attachments: FileAttachment[],
    options?: RequestOptions,
  ): Promise<AttachmentResult> {
    return this.#attachments(uuid, 'add-file', attachments, options);
  }

  /** Detaches files from ATTACHMENT fields. See {@link addFiles} for the result. */
  removeFiles(
    uuid: string,
    attachments: FileAttachment[],
    options?: RequestOptions,
  ): Promise<AttachmentResult> {
    return this.#attachments(uuid, 'remove-file', attachments, options);
  }

  /**
   * Recorded changes of the object, newest first.
   *
   * @deprecated The API deprecated `GET /object/{uuid}/history`. Use
   * {@link pagedHistory}, which avoids the expensive total count.
   */
  history(
    uuid: string,
    opts?: HistoryListOptions,
    options?: RequestOptions,
  ): Promise<HistoryResponse<ObjectHistoryEntry>> {
    return this.fetchHistory(`object/${seg(uuid)}/history`, (w) => w, opts, options);
  }

  /**
   * One page of the object's changes, newest first. Unlike {@link history} it
   * reports `hasMore` instead of a total. The API allows at most 200 entries
   * per page.
   */
  async pagedHistory(
    uuid: string,
    opts?: HistoryListOptions,
    options?: RequestOptions,
  ): Promise<PagedHistoryResponse<ObjectHistoryEntry>> {
    const query = encodeParams({
      page: opts?.page || undefined,
      per_page: opts?.perPage || undefined,
    });
    const w = await this.http.json<Wire>(
      { method: 'GET', path: `object/${seg(uuid)}/paged-history`, query },
      options,
    );
    return pagedHistoryFromApi(w ?? {}, (e) => e);
  }

  /** Lists one page of the object's comments. Without options the first page with the API default size is returned. */
  async commentsList(
    objectUuid: string,
    opts?: PageOptions,
    options?: RequestOptions,
  ): Promise<ObjectCommentListResponse> {
    const w = await this.http.json<Wire>(
      { method: 'GET', path: commentsPath(objectUuid), query: encodePageOptions(opts) },
      options,
    );
    return objectCommentListFromApi(w ?? {});
  }

  /**
   * Writes a comment on the object and returns the new comment's UUID
   * (`Location-UUID` header, falling back to `Location`). The text must not be empty.
   */
  async commentCreate(
    objectUuid: string,
    input: ObjectCommentInput,
    options?: RequestOptions,
  ): Promise<string> {
    const res = await this.http.send(
      { method: 'POST', path: commentsPath(objectUuid), body: { text: input.text } },
      options,
    );
    return uuidFromLocationUuid(res.headers);
  }

  async commentDelete(
    objectUuid: string,
    commentUuid: string,
    options?: RequestOptions,
  ): Promise<void> {
    await this.http.send({ method: 'DELETE', path: commentPath(objectUuid, commentUuid) }, options);
  }

  /** Marks a comment as resolved (`PUT .../resolution`). */
  async commentResolve(
    objectUuid: string,
    commentUuid: string,
    options?: RequestOptions,
  ): Promise<void> {
    await this.http.send(
      { method: 'PUT', path: `${commentPath(objectUuid, commentUuid)}/resolution` },
      options,
    );
  }

  /** Reopens a resolved comment (`DELETE .../resolution`). */
  async commentReopen(
    objectUuid: string,
    commentUuid: string,
    options?: RequestOptions,
  ): Promise<void> {
    await this.http.send(
      { method: 'DELETE', path: `${commentPath(objectUuid, commentUuid)}/resolution` },
      options,
    );
  }

  async #attachments(
    uuid: string,
    action: string,
    attachments: FileAttachment[],
    options?: RequestOptions,
  ): Promise<AttachmentResult> {
    const res = await this.http.send(
      {
        method: 'POST',
        path: `object/${seg(uuid)}/${action}`,
        body: attachments.map(fileAttachmentToApi),
      },
      options,
    );
    return { status: res.status, body: res.json() };
  }
}
