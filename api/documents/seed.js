import 'dotenv/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { directiveIds, sampleBytes } from '../ai/directives.js';
import { approvedDigest } from '../../intake/reviewed.js';
import { createS3Documents } from './s3.js';

const bucket = process.env.S3_DOCUMENT_BUCKET;
if (!bucket?.trim()) throw new Error('Set S3_DOCUMENT_BUCKET.');
const client = new S3Client({});
const documents = createS3Documents({ bucket, client });
try {
  for (const id of directiveIds) {
    const bytes = await sampleBytes(id);
    let existing = false;
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: 'official/' + id + '.pdf',
          Body: bytes,
          ContentType: 'application/pdf',
          CacheControl: 'private, no-store',
          ChecksumSHA256: Buffer.from(approvedDigest(id), 'hex').toString('base64'),
          IfNoneMatch: '*',
        }),
        { abortSignal: AbortSignal.timeout(240000) },
      );
    } catch (error) {
      if (error.name !== 'PreconditionFailed')
        throw new Error('Could not seed circular ' + id + '.');
      existing = true;
    }
    await documents.sourceLink(id);
    console.log(
      'Verified circular ' +
        id +
        ' (' +
        bytes.length +
        ' bytes)' +
        (existing ? ' already present.' : '.'),
    );
  }
} finally {
  client.destroy();
}
