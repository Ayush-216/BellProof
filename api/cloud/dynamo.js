import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import documents from '../../data/fixtures/documents.json' with { type: 'json' };
import { resolveBoard } from '../../engine/index.js';
import { StoreError } from '../errors.js';

const BOARD_PK = 'BOARD#DELHI';
const CURRENT_SK = 'CURRENT';
const revisionSk = (revision) => `REVISION#${String(revision).padStart(12, '0')}`;
const baselineDocument = documents.find((document) => document.id === '1054');
const baselineBoard = resolveBoard([baselineDocument], baselineDocument.date);

function boardFrom(item) {
  return { revision: item.revision, asOf: item.asOf, decisions: item.decisions };
}

function currentItem({ revision, runStartRevision, document, board, now }) {
  return {
    PK: BOARD_PK,
    SK: CURRENT_SK,
    revision,
    runStartRevision,
    circularId: document.id,
    asOf: board.asOf,
    decisions: board.decisions,
    updatedAt: now,
  };
}

function revisionItem({ revision, runStartRevision, document, board, action, actor, now }) {
  return {
    PK: BOARD_PK,
    SK: revisionSk(revision),
    revision,
    runStartRevision,
    circularId: document.id,
    action,
    actor,
    createdAt: now,
    document,
    board: { asOf: board.asOf, decisions: board.decisions },
  };
}

function isConditionalFailure(error) {
  return (
    error?.name === 'ConditionalCheckFailedException' ||
    error?.name === 'TransactionCanceledException'
  );
}

export function createDynamoStore({
  tableName,
  client,
  send,
  now = () => new Date().toISOString(),
} = {}) {
  if (!tableName) throw new Error('DynamoDB table name is required.');
  const documentClient =
    send ??
    DynamoDBDocumentClient.from(client ?? new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    });
  const execute = typeof documentClient === 'function'
    ? documentClient
    : (command) => documentClient.send(command);

  async function getItem(PK, SK) {
    const result = await execute(
      new GetCommand({ TableName: tableName, Key: { PK, SK }, ConsistentRead: true }),
    );
    return result.Item ?? null;
  }

  async function current() {
    const item = await getItem(BOARD_PK, CURRENT_SK);
    if (!item) {
      throw new StoreError('UNAVAILABLE', 'The published advisory has not been seeded yet.');
    }
    return item;
  }

  async function queryBoard(skCondition, values) {
    const items = [];
    let startKey;
    do {
      const result = await execute(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: `PK = :pk AND ${skCondition}`,
          ExpressionAttributeValues: { ':pk': BOARD_PK, ...values },
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      );
      items.push(...(result.Items ?? []));
      startKey = result.LastEvaluatedKey;
    } while (startKey);
    return items;
  }

  async function seedBoard() {
    const timestamp = now();
    try {
      await execute(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: currentItem({
                  revision: 1,
                  runStartRevision: 1,
                  document: baselineDocument,
                  board: baselineBoard,
                  now: timestamp,
                }),
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            {
              Put: {
                TableName: tableName,
                Item: revisionItem({
                  revision: 1,
                  runStartRevision: 1,
                  document: baselineDocument,
                  board: baselineBoard,
                  action: 'seed',
                  actor: 'system',
                  now: timestamp,
                }),
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
          ],
        }),
      );
      return { seeded: true, board: { revision: 1, ...baselineBoard } };
    } catch (error) {
      if (!isConditionalFailure(error)) throw error;
      return { seeded: false, board: boardFrom(await current()) };
    }
  }

  async function putCircularMetadata(metadata) {
    await execute(
      new PutCommand({
        TableName: tableName,
        Item: {
          PK: `CIRCULAR#${metadata.id}`,
          SK: 'META',
          ...metadata,
          updatedAt: now(),
        },
      }),
    );
  }

  async function readBoard() {
    return boardFrom(await current());
  }

  async function documentsAt(revision) {
    const base = await getItem(BOARD_PK, revisionSk(revision));
    if (!base) throw new StoreError('STALE_DRAFT', 'That revision is no longer available.');
    const rows = await queryBoard('SK BETWEEN :from AND :to', {
      ':from': revisionSk(base.runStartRevision),
      ':to': revisionSk(revision),
    });
    return rows.sort((a, b) => a.revision - b.revision).map((row) => row.document);
  }

  function checkRevision(baseRevision, item) {
    if (item.revision !== baseRevision) {
      throw new StoreError(
        'STALE_DRAFT',
        'A newer advisory was published. Refresh and review again.',
      );
    }
  }

  async function saveDraft({ baseRevision, document, board, diff, issues = [], actorSub }) {
    const item = await current();
    checkRevision(baseRevision, item);
    if (issues.length || !document || !board || board.asOf !== document.date) {
      throw new StoreError('REVIEW_REQUIRED', 'Review the document and board before saving.');
    }
    const history = await documentsAt(baseRevision);
    if (document.date <= item.asOf || history.some((entry) => entry.id === document.id)) {
      throw new StoreError(
        'OUT_OF_ORDER',
        'Choose a new circular dated after the current advisory.',
      );
    }

    const draftId = randomUUID();
    const candidate = { document, board, diff, issues };
    const timestamp = now();
    try {
      await execute(
        new TransactWriteCommand({
          TransactItems: [
            {
              ConditionCheck: {
                TableName: tableName,
                Key: { PK: BOARD_PK, SK: CURRENT_SK },
                ConditionExpression: 'revision = :baseRevision',
                ExpressionAttributeValues: { ':baseRevision': baseRevision },
              },
            },
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: `DRAFT#${draftId}`,
                  SK: 'META',
                  draftId,
                  baseRevision,
                  candidate,
                  createdBy: actorSub ?? '',
                  createdAt: timestamp,
                  expiresAt: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
                },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
          ],
        }),
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new StoreError(
          'STALE_DRAFT',
          'A newer advisory was published. Refresh and review again.',
        );
      }
      throw error;
    }
    return { draftId, baseRevision, ...candidate };
  }

  async function append({ candidate, action, actor, expectedRevision, runStartRevision }) {
    const revision = expectedRevision + 1;
    const timestamp = now();
    const nextRunStart = action === 'reset' ? revision : runStartRevision;
    try {
      await execute(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: tableName,
                Key: { PK: BOARD_PK, SK: CURRENT_SK },
                UpdateExpression:
                  'SET revision = :revision, runStartRevision = :runStart, circularId = :circularId, asOf = :asOf, decisions = :decisions, updatedAt = :updatedAt',
                ConditionExpression: 'revision = :expectedRevision',
                ExpressionAttributeValues: {
                  ':revision': revision,
                  ':runStart': nextRunStart,
                  ':circularId': candidate.document.id,
                  ':asOf': candidate.board.asOf,
                  ':decisions': candidate.board.decisions,
                  ':updatedAt': timestamp,
                  ':expectedRevision': expectedRevision,
                },
              },
            },
            {
              Put: {
                TableName: tableName,
                Item: revisionItem({
                  revision,
                  runStartRevision: nextRunStart,
                  document: candidate.document,
                  board: candidate.board,
                  action,
                  actor,
                  now: timestamp,
                }),
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
          ],
        }),
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new StoreError(
          'STALE_DRAFT',
          'A newer advisory was published. Refresh and review again.',
        );
      }
      throw error;
    }
    return { revision, asOf: candidate.board.asOf, decisions: candidate.board.decisions };
  }

  async function publish({ draftId, baseRevision, actor }) {
    const draft = await getItem(`DRAFT#${draftId}`, 'META');
    if (!draft) throw new StoreError('DRAFT_NOT_FOUND', 'Unknown draft.');
    const item = await current();
    checkRevision(draft.baseRevision, item);
    checkRevision(baseRevision, item);
    return append({
      candidate: draft.candidate,
      action: 'publish',
      actor,
      expectedRevision: item.revision,
      runStartRevision: item.runStartRevision,
    });
  }

  async function reset(actor) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const item = await current();
      try {
        return await append({
          candidate: { document: baselineDocument, board: baselineBoard },
          action: 'reset',
          actor,
          expectedRevision: item.revision,
          runStartRevision: item.runStartRevision,
        });
      } catch (error) {
        if (error.code !== 'STALE_DRAFT' || attempt === 2) throw error;
      }
    }
    throw new StoreError('STALE_DRAFT', 'Reset raced another publication. Try again.');
  }

  async function history() {
    const rows = await queryBoard('begins_with(SK, :prefix)', { ':prefix': 'REVISION#' });
    return rows
      .sort((a, b) => a.revision - b.revision)
      .map(({ revision, action, actor, circularId, createdAt }) => ({
        revision,
        action,
        actor,
        circularId,
        createdAt,
      }));
  }

  async function family(sub) {
    const item = await getItem(`FAMILY#${sub}`, 'PROFILE');
    return item
      ? { version: item.version, children: item.children }
      : { version: 0, children: null };
  }

  async function saveFamily(sub, { version, children }) {
    try {
      await execute(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `FAMILY#${sub}`, SK: 'PROFILE' },
          UpdateExpression: 'SET #version = :nextVersion, children = :children, updatedAt = :updatedAt',
          ConditionExpression:
            version === 0
              ? 'attribute_not_exists(PK) OR #version = :expectedVersion'
              : '#version = :expectedVersion',
          ExpressionAttributeNames: { '#version': 'version' },
          ExpressionAttributeValues: {
            ':nextVersion': version + 1,
            ':expectedVersion': version,
            ':children': children,
            ':updatedAt': now(),
          },
        }),
      );
      return true;
    } catch (error) {
      if (isConditionalFailure(error)) return false;
      throw error;
    }
  }

  async function createUploadIntent(intent) {
    await execute(
      new PutCommand({
        TableName: tableName,
        Item: { PK: `UPLOAD#${intent.uploadId}`, SK: 'META', ...intent },
        ConditionExpression: 'attribute_not_exists(PK)',
      }),
    );
    return intent;
  }

  async function getUploadIntent(uploadId) {
    return getItem(`UPLOAD#${uploadId}`, 'META');
  }

  async function updateUploadIntent(uploadId, status) {
    await execute(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `UPLOAD#${uploadId}`, SK: 'META' },
        UpdateExpression: 'SET #status = :status, updatedAt = :updatedAt',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':status': status, ':updatedAt': now() },
      }),
    );
  }

  return {
    seedBoard,
    putCircularMetadata,
    readBoard,
    documentsAt,
    saveDraft,
    publish,
    reset,
    history,
    family,
    saveFamily,
    createUploadIntent,
    getUploadIntent,
    updateUploadIntent,
  };
}
