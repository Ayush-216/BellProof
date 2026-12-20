import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import documents from '../data/fixtures/documents.json' with { type: 'json' };
import { createDynamoStore } from '../api/cloud/dynamo.js';
import { awsRequestHandler, cloudOptions, parseArgs, root, stackOutputs } from './cloud-common.mjs';

const approved = new Map([
  ['1054', 'dd7d73b3fae5b458f83d54ec80e305abfe29f26328a4b76d096c41a9c181e2d6'],
  ['1056', '39ad67574de71dc6d58eb243463ed80ab4cb8eebf1a25d073a0230acc0294d95'],
  ['1071', '7ddfe60495ee784fd0ce44b7fb917e2f4225cec0ffc237602af7d24ec86784fb'],
]);

export async function seedCloud({ tableName, bucket, region, profile }) {
  process.env.AWS_REGION = region;
  if (profile) process.env.AWS_PROFILE = profile;
  const requestHandler = awsRequestHandler();
  const s3 = new S3Client({ region, requestHandler });
  const store = createDynamoStore({ tableName, client: new DynamoDBClient({ region, requestHandler }) });

  for (const [id, expectedHash] of approved) {
    const bytes = readFileSync(join(root, 'data', `${id}.pdf`));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== expectedHash) {
      throw new Error(`data/${id}.pdf hash mismatch. Use the original team-kit PDF.`);
    }
    const key = `circulars/${id}.pdf`;
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentType: 'application/pdf',
        Metadata: { sha256, circularId: id },
      }),
    );
    const document = documents.find((entry) => entry.id === id);
    await store.putCircularMetadata({
      id,
      date: document.date,
      key,
      sha256,
      size: bytes.length,
      ruleCount: document.rules.length,
    });
    console.log(`Seeded private s3://${bucket}/${key} (${bytes.length} bytes, sha256 verified)`);
  }

  const result = await store.seedBoard();
  console.log(
    result.seeded
      ? 'Seeded DynamoDB board at Circular 1054, revision 1.'
      : `DynamoDB board already exists at revision ${result.board.revision}; left unchanged.`,
  );
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = cloudOptions(parseArgs());
  const outputs = stackOutputs(options);
  await seedCloud({
    tableName: process.env.TABLE_NAME ?? outputs.TableName,
    bucket: process.env.PDF_BUCKET ?? outputs.PdfBucketName,
    region: options.region,
    profile: options.profile,
  });
}
