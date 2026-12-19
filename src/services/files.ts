import { SeventhingsError } from '../errors.js';
import { uuidFromLocationUuid } from '../helpers.js';
import type { RequestOptions } from '../http.js';
import {
  fileFromApi,
  fileListFromApi,
  type FileInfo,
  type FileListResponse,
} from '../models/files.js';
import type { ListOptions } from '../models/list.js';
import { encodeListOptions } from '../query.js';
import type { Wire } from '../models/wire.js';
import { Service, seg } from './base.js';

/** Data accepted by {@link FilesService.upload}. */
export type UploadData = Blob | Uint8Array | ArrayBuffer | ReadableStream<Uint8Array>;

export interface UploadOptions extends RequestOptions {
  /** MIME type of the file. Defaults to the Blob's type, else application/octet-stream. */
  contentType?: string | undefined;
}

/** Uploaded files. Attach them to objects with `objects.addFiles`. */
export class FilesService extends Service {
  /**
   * Lists the first page of files (server default page size, 50) without
   * filtering. Use {@link listPaged} for pagination and filtering.
   */
  async list(options?: RequestOptions): Promise<FileInfo[]> {
    const w = await this.http.json<Wire>({ method: 'GET', path: 'files' }, options);
    return ((w?.items ?? []) as Wire[]).map(fileFromApi);
  }

  /**
   * Lists one page of files. Supports `page`, `perPage` and `filters` on the
   * fields uuid, name, type, size and created_at (e.g. `Filter.like('name',
   * 'invoice')`, `Filter.eq('type', 'application/pdf')`); an unknown filter
   * field is refused with 400. The endpoint does not support sorting: `sort` is
   * not sent. Without options the first page is returned.
   */
  async listPaged(opts?: ListOptions, options?: RequestOptions): Promise<FileListResponse> {
    const w = await this.http.json<Wire>(
      {
        method: 'GET',
        path: 'files',
        query: encodeListOptions(opts && { ...opts, sort: undefined }),
      },
      options,
    );
    return fileListFromApi(w ?? {});
  }

  async get(uuid: string, options?: RequestOptions): Promise<FileInfo> {
    const w = await this.http.json<Wire>({ method: 'GET', path: `file/${seg(uuid)}` }, options);
    return fileFromApi(w ?? {});
  }

  /** Uploads a file (multipart form field `data`) and returns its UUID. */
  async upload(filename: string, data: UploadData, options: UploadOptions = {}): Promise<string> {
    const { contentType, ...requestOptions } = options;
    const blob = await toBlob(data, contentType);
    const form = new FormData();
    form.append('data', blob, filename);
    const res = await this.http.send(
      { method: 'POST', path: 'file', form, accept: null },
      requestOptions,
    );
    return uuidFromLocationUuid(res.headers);
  }

  /** Downloads the file's content. */
  async getData(uuid: string, options?: RequestOptions): Promise<Uint8Array> {
    const res = await this.http.send(
      { method: 'GET', path: `file/${seg(uuid)}/data`, accept: null },
      options,
    );
    return res.body;
  }

  /** Downloads the file's thumbnail image. */
  async getThumbnail(uuid: string, options?: RequestOptions): Promise<Uint8Array> {
    const res = await this.http.send(
      { method: 'GET', path: `file/${seg(uuid)}/thumbnail`, accept: null },
      options,
    );
    return res.body;
  }

  /**
   * Downloads a thumbnail fitted within width x height pixels, keeping the
   * aspect ratio. Both dimensions must be integers between 1 and 2000. The API
   * creates and caches each new size, and answers 422 once a file has reached
   * its limit of stored sizes.
   */
  async getThumbnailWithSize(
    uuid: string,
    width: number,
    height: number,
    options?: RequestOptions,
  ): Promise<Uint8Array> {
    if (!validThumbnailSize(width) || !validThumbnailSize(height)) {
      throw new SeventhingsError('thumbnail width and height must be between 1 and 2000');
    }
    const res = await this.http.send(
      {
        method: 'GET',
        path: `file/${seg(uuid)}/thumbnail`,
        query: `width=${width}&height=${height}`,
        accept: null,
      },
      options,
    );
    return res.body;
  }
}

const validThumbnailSize = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 2000;

async function toBlob(data: UploadData, contentType: string | undefined): Promise<Blob> {
  if (data instanceof Blob) {
    return contentType && contentType !== data.type
      ? new Blob([data], { type: contentType })
      : data;
  }
  const type = contentType ?? 'application/octet-stream';
  if (data instanceof ReadableStream) {
    return new Blob([await new Response(data).arrayBuffer()], { type });
  }
  return new Blob([data as BlobPart], { type });
}
