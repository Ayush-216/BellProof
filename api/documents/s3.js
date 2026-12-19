import { createHash, randomUUID } from 'node:crypto';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { maxPdfBytes } from '../../intake/index.js';
import { approvedDigest, identify } from '../../intake/reviewed.js';

const uploadSeconds = 300;
const previewMinutes = 15;
const downloadSeconds = 120;
const pdfType = 'application/pdf';
const sourceKey = (id) => 'official/' + id + '.pdf';

export class DocumentAccessError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function missingDocument() {
  return new DocumentAccessError(
    404,
    'DOCUMENT_NOT_FOUND',
    'The PDF is unavailable. For an upload, select the file and try again.',
  );
}
function unavailable() {
  return new DocumentAccessError(
    503,
    'DOCUMENT_STORAGE_UNAVAILABLE',
    'Document storage is temporarily unavailable.',
  );
}
function uploadKey(subject, uploadId) {
  if (typeof subject !== 'string' || !subject) throw new Error('Verified upload owner required.');
  const owner = createHash('sha256').update(subject).digest('hex');
  return 'staging/' + owner + '/' + uploadId;
}

export function createS3Documents({
  bucket,
  client,
  now = Date.now,
  signPost = createPresignedPost,
  signGet = getSignedUrl,
} = {}) {
  if (!bucket?.trim()) throw new Error('Set S3_DOCUMENT_BUCKET before using S3 documents.');
  const s3 = client ?? new S3Client({});

  async function send(command) {
    try {
      return await s3.send(command);
    } catch (error) {
      if (error.name === 'NoSuchKey' || error.name === 'NotFound') throw missingDocument();
      throw unavailable();
    }
  }

  async function grantUpload(subject, size) {
    if (!Number.isSafeInteger(size) || size < 1 || size > maxPdfBytes) {
      throw new DocumentAccessError(
        400,
        'INVALID_UPLOAD_SIZE',
        'Choose a PDF between 1 byte and 15 MiB.',
      );
    }
    const uploadId = randomUUID();
    const fields = {
      'Content-Type': pdfType,
      success_action_status: '204',
      'x-amz-meta-preview-until': String(now() + previewMinutes * 60000),
      'x-amz-meta-expected-size': String(size),
    };
    try {
      const grant = await signPost(s3, {
        Bucket: bucket,
        Key: uploadKey(subject, uploadId),
        Expires: uploadSeconds,
        Fields: fields,
        Conditions: [['content-length-range', size, size]],
      });
      return { uploadId, url: grant.url, fields: grant.fields };
    } catch {
      throw unavailable();
    }
  }

  async function readPdf(key, { staged = false } = {}) {
    const object = await send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    try {
      if (
        object.ContentType !== pdfType ||
        !Number.isInteger(object.ContentLength) ||
        object.ContentLength < 1 ||
        object.ContentLength > maxPdfBytes
      ) {
        throw new DocumentAccessError(
          422,
          'REVIEW_REQUIRED',
          'Stored PDF metadata did not pass verification.',
        );
      }
      if (staged) {
        const expires = object.Metadata?.['preview-until'];
        if (!/^\d{13}$/.test(expires ?? '') || Number(expires) <= now()) {
          throw new DocumentAccessError(
            410,
            'UPLOAD_EXPIRED',
            'The upload expired. Select the file and try again.',
          );
        }
        if (object.Metadata?.['expected-size'] !== String(object.ContentLength)) {
          throw new DocumentAccessError(
            422,
            'REVIEW_REQUIRED',
            'The uploaded PDF size differs from the upload request.',
          );
        }
      }
      const chunks = [];
      let total = 0;
      for await (const chunk of object.Body) {
        total += chunk.byteLength;
        if (total > object.ContentLength || total > maxPdfBytes) {
          throw new DocumentAccessError(
            422,
            'REVIEW_REQUIRED',
            'The uploaded PDF exceeded its verified size.',
          );
        }
        chunks.push(chunk);
      }
      if (total !== object.ContentLength) throw unavailable();
      return Buffer.concat(chunks, total);
    } catch (error) {
      if (error instanceof DocumentAccessError) throw error;
      throw unavailable();
    } finally {
      object.Body?.destroy?.();
    }
  }

  async function readSample(id) {
    if (!approvedDigest(id)) throw missingDocument();
    const bytes = await readPdf(sourceKey(id));
    if (identify(bytes)?.id !== id) throw unavailable();
    return bytes;
  }

  async function sourceLink(id) {
    const digest = approvedDigest(id);
    if (!digest) throw missingDocument();
    const Key = sourceKey(id);
    const source = await send(
      new HeadObjectCommand({ Bucket: bucket, Key, ChecksumMode: 'ENABLED' }),
    );
    if (
      source.ContentType !== pdfType ||
      source.ChecksumSHA256 !== Buffer.from(digest, 'hex').toString('base64')
    )
      throw unavailable();
    try {
      const url = await signGet(
        s3,
        new GetObjectCommand({
          Bucket: bucket,
          Key,
          ResponseContentType: pdfType,
          ResponseCacheControl: 'private, no-store',
          ResponseContentDisposition: 'attachment; filename="BellProof-' + id + '.pdf"',
        }),
        { expiresIn: downloadSeconds },
      );
      return { url, expiresIn: downloadSeconds };
    } catch {
      throw unavailable();
    }
  }

  return {
    grantUpload,
    readUpload: (subject, id) => readPdf(uploadKey(subject, id), { staged: true }),
    readSample,
    sourceLink,
    close: () => {
      if (!client) s3.destroy();
    },
  };
}
