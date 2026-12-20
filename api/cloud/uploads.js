import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { maxPdfBytes } from '../../intake/index.js';
import { directiveIds, identify } from '../../intake/reviewed.js';
import { StoreError } from '../errors.js';

async function bodyBytes(body) {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

export function createCloudUploads({
  store,
  bucket,
  client,
  send,
  presign,
  now = () => Date.now(),
} = {}) {
  if (!bucket) throw new Error('Private PDF bucket name is required.');
  const s3 = client ?? new S3Client({});
  const execute = send ?? ((command) => s3.send(command));
  const sign = presign ?? ((command, options) => getSignedUrl(s3, command, options));

  async function createUpload({ actorSub, size }) {
    const uploadId = randomUUID();
    const key = `uploads/${actorSub}/${uploadId}.pdf`;
    const intent = {
      uploadId,
      ownerSub: actorSub,
      key,
      expectedSize: size,
      contentType: 'application/pdf',
      status: 'pending',
      createdAt: new Date(now()).toISOString(),
      expiresAt: Math.floor(now() / 1000) + 15 * 60,
    };
    await store.createUploadIntent(intent);
    const uploadUrl = await sign(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentLength: size,
        ContentType: 'application/pdf',
      }),
      { expiresIn: 300 },
    );
    return {
      uploadId,
      uploadUrl,
      method: 'PUT',
      expiresIn: 300,
      headers: { 'Content-Type': 'application/pdf' },
    };
  }

  async function readObject(key) {
    const result = await execute(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const bytes = await bodyBytes(result.Body);
    if (!bytes.length || bytes.length > maxPdfBytes) {
      throw new StoreError('REVIEW_REQUIRED', 'PDF size is outside the approved limit.');
    }
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new StoreError('REVIEW_REQUIRED', 'Uploaded file is not a PDF.');
    }
    return bytes;
  }

  async function sampleBytes(sampleId) {
    if (!directiveIds.includes(sampleId)) {
      throw new StoreError('INVALID_SAMPLE', 'Choose one approved sample ID.');
    }
    let bytes;
    try {
      bytes = await readObject(`circulars/${sampleId}.pdf`);
    } catch (error) {
      if (error instanceof StoreError) throw error;
      throw new StoreError('UNAVAILABLE', 'Sample PDF is unavailable in private storage.');
    }
    if (identify(bytes)?.id !== sampleId) {
      throw new StoreError('REVIEW_REQUIRED', 'Seeded PDF does not match the approved hash.');
    }
    return bytes;
  }

  async function uploadBytes({ uploadId, actorSub }) {
    const intent = await store.getUploadIntent(uploadId);
    if (!intent) throw new StoreError('UPLOAD_NOT_FOUND', 'Unknown upload.');
    if (intent.ownerSub !== actorSub) {
      throw new StoreError('FORBIDDEN', 'This upload belongs to another administrator.');
    }
    if (intent.status === 'used' || intent.status === 'rejected') {
      throw new StoreError('UPLOAD_EXPIRED', 'This upload can no longer be previewed.');
    }
    if (intent.expiresAt <= Math.floor(now() / 1000)) {
      await store.updateUploadIntent(uploadId, 'expired');
      throw new StoreError('UPLOAD_EXPIRED', 'This upload expired. Upload the PDF again.');
    }

    let head;
    try {
      head = await execute(new HeadObjectCommand({ Bucket: bucket, Key: intent.key }));
    } catch {
      throw new StoreError('UPLOAD_NOT_FOUND', 'The PDF has not finished uploading.');
    }
    if (
      head.ContentLength !== intent.expectedSize ||
      head.ContentLength > maxPdfBytes ||
      head.ContentType !== 'application/pdf'
    ) {
      await store.updateUploadIntent(uploadId, 'rejected');
      throw new StoreError('REVIEW_REQUIRED', 'Uploaded PDF size or type does not match.');
    }

    const bytes = await readObject(intent.key);
    if (!identify(bytes)) {
      await store.updateUploadIntent(uploadId, 'rejected');
      try {
        await execute(new DeleteObjectCommand({ Bucket: bucket, Key: intent.key }));
      } catch {
        // Lifecycle expiry is the backstop; rejection is already recorded.
      }
      throw new StoreError(
        'REVIEW_REQUIRED',
        'PDF bytes do not match an approved historical circular.',
      );
    }
    await store.updateUploadIntent(uploadId, 'verified');
    return bytes;
  }

  async function markUsed(uploadId) {
    if (uploadId) await store.updateUploadIntent(uploadId, 'used');
  }

  return { createUpload, sampleBytes, uploadBytes, markUsed };
}
