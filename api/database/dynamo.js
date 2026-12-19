import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { loadBaseline, StoreError, checkRevision, checkCandidate } from './replay.js';

const headKey = { pk: 'REPLAY', sk: 'HEAD' };
const revisionPrefix = 'REV#';
const revisionKey = (revision) => ({
  pk: 'REPLAY',
  sk: revisionPrefix + String(revision).padStart(16, '0'),
});
const draftKey = (draftId) => ({ pk: 'DRAFT#' + draftId, sk: 'DRAFT' });
const familyKey = (subject) => ({ pk: 'FAMILY#' + subject, sk: 'PROFILE' });
const absent = 'attribute_not_exists(pk)';
const draftLifetimeSeconds = 60 * 60;

function staleDraft() {
  return new StoreError('STALE_DRAFT', 'A newer advisory was published. Refresh and review again.');
}
function missingDraft() {
  return new StoreError('DRAFT_NOT_FOUND', 'Draft unavailable. Preview the circular again.');
}
function isConditional(error) {
  return error.name === 'ConditionalCheckFailedException';
}
function utcTimestamp() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}
function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export async function openDynamoStore({ tableName, documentClient } = {}) {
  if (!tableName?.trim()) throw new Error('Set DYNAMODB_TABLE before using DynamoDB.');
  const sdk = documentClient ? null : new DynamoDBClient({});
  const client =
    documentClient ??
    DynamoDBDocumentClient.from(sdk, {
      marshallOptions: { removeUndefinedValues: true },
    });

  async function get(key) {
    const { Item } = await client.send(
      new GetCommand({ TableName: tableName, Key: key, ConsistentRead: true }),
    );
    return Item;
  }

  async function query(expression, values) {
    const items = [];
    let startKey;
    do {
      const response = await client.send(
        new QueryCommand({
          TableName: tableName,
          ConsistentRead: true,
          KeyConditionExpression: expression,
          ExpressionAttributeValues: values,
          ExclusiveStartKey: startKey,
        }),
      );
      items.push(...(response.Items ?? []));
      startKey = response.LastEvaluatedKey;
    } while (startKey);
    return items;
  }

  function put(item, condition = absent, values, names) {
    return {
      Put: {
        TableName: tableName,
        Item: item,
        ConditionExpression: condition,
        ExpressionAttributeValues: values,
        ExpressionAttributeNames: names,
      },
    };
  }
  function check(key, condition, values, names) {
    return {
      ConditionCheck: {
        TableName: tableName,
        Key: key,
        ConditionExpression: condition,
        ExpressionAttributeValues: values,
        ExpressionAttributeNames: names,
      },
    };
  }

  // Transactions may briefly conflict before the winning revision is visible.
  // Retry transient conflicts with the same request token and expected version.
  async function transact(items) {
    const command = new TransactWriteCommand({
      TransactItems: items,
      ClientRequestToken: randomUUID(),
    });
    for (let attempt = 0; ; attempt++) {
      try {
        await client.send(command);
        return true;
      } catch (error) {
        if (error.name !== 'TransactionCanceledException') throw error;
        const codes = error.CancellationReasons?.map((reason) => reason.Code) ?? [];
        if (codes.includes('ConditionalCheckFailed')) return false;
        if (!codes.includes('TransactionConflict') || attempt >= 3) throw error;
        await setTimeout(25 * (attempt + 1) + Math.floor(Math.random() * 25));
      }
    }
  }

  function head(currentRevision, epoch, { asOf, decisions }) {
    return { ...headKey, revision: currentRevision, epoch, board: { asOf, decisions } };
  }
  function revisionRecord(revision, epoch, document, action, actor) {
    return {
      ...revisionKey(revision),
      revision,
      epoch,
      document,
      action,
      actor,
      circularId: String(document.id),
      createdAt: utcTimestamp(),
    };
  }
  async function seed() {
    if (await get(headKey)) return;
    const { document, board } = loadBaseline();
    if (
      !(await transact([
        put(head(1, 1, board)),
        put(revisionRecord(1, 1, document, 'seed', 'system')),
      ])) &&
      !(await get(headKey))
    ) {
      throw new Error('Could not initialize the BellProof replay.');
    }
  }
  try {
    await seed();
  } catch (error) {
    sdk?.destroy();
    throw error;
  }

  async function readBoard() {
    const { revision, board } = await get(headKey);
    return { revision, ...board };
  }

  async function documentsAt(revision) {
    const record = await get(revisionKey(revision));
    if (!record) throw new Error('Missing advisory revision.');
    const rows = await query('pk = :replay AND sk BETWEEN :start AND :end', {
      ':replay': headKey.pk,
      ':start': revisionKey(record.epoch).sk,
      ':end': revisionKey(revision).sk,
    });
    return rows.map((row) => row.document);
  }

  async function saveDraft({ baseRevision, document, board, diff, issues = [], actor }) {
    if (!actor) throw new Error('A verified draft owner is required.');
    const current = await readBoard();
    checkRevision(baseRevision, current);
    checkCandidate({ document, board, issues }, current, await documentsAt(baseRevision));
    const draftId = randomUUID();
    const candidate = { draftId, baseRevision, document, board, diff, issues };
    const saved = await transact([
      check(headKey, '#revision = :base', { ':base': baseRevision }, { '#revision': 'revision' }),
      put({
        ...draftKey(draftId),
        candidate,
        owner: actor,
        expiresAt: nowSeconds() + draftLifetimeSeconds,
      }),
    ]);
    if (!saved) throw staleDraft();
    return candidate;
  }

  async function publish({ draftId, baseRevision, actor }) {
    const key = draftKey(draftId);
    const draft = await get(key);
    if (!draft || !actor || draft.owner !== actor || draft.expiresAt <= nowSeconds())
      throw missingDraft();
    const current = await get(headKey);
    checkRevision(draft.candidate.baseRevision, current);
    checkRevision(baseRevision, current);
    const next = await advance(current, draft.candidate, 'publish', actor, [
      check(
        key,
        '#owner = :owner AND expiresAt > :now',
        { ':owner': actor, ':now': nowSeconds() },
        { '#owner': 'owner' },
      ),
    ]);
    if (next) return next;
    if ((await get(headKey)).revision !== current.revision) throw staleDraft();
    throw missingDraft();
  }

  async function advance(current, candidate, action, actor, checks = []) {
    const revision = current.revision + 1;
    const epoch = action === 'reset' ? revision : current.epoch;
    const next = head(revision, epoch, candidate.board);
    const committed = await transact([
      put(next, '#revision = :base', { ':base': current.revision }, { '#revision': 'revision' }),
      put(revisionRecord(revision, epoch, candidate.document, action, actor)),
      ...checks,
    ]);
    return committed ? { revision, ...next.board } : null;
  }

  async function reset(actor) {
    const baseline = loadBaseline();
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = await get(headKey);
      const next = await advance(current, baseline, 'reset', actor);
      if (next) return next;
    }
    throw staleDraft();
  }

  async function history() {
    const rows = await query('pk = :replay AND begins_with(sk, :prefix)', {
      ':replay': headKey.pk,
      ':prefix': revisionPrefix,
    });
    return rows.map(({ revision, action, actor, circularId, createdAt }) => ({
      revision,
      action,
      actor,
      circularId,
      createdAt,
    }));
  }

  const profiles = {
    async read(subject) {
      if (!subject) throw new Error('A verified family owner is required.');
      const item = await get(familyKey(subject));
      return item
        ? { version: item.version, children: item.children }
        : { version: 0, children: null };
    },
    async write(subject, { version, children }) {
      if (!subject) throw new Error('A verified family owner is required.');
      const next = { version: version + 1, children };
      try {
        await client.send(
          new PutCommand({
            TableName: tableName,
            Item: { ...familyKey(subject), ...next },
            ConditionExpression: version === 0 ? absent : '#version = :current',
            ExpressionAttributeNames: version === 0 ? undefined : { '#version': 'version' },
            ExpressionAttributeValues: version === 0 ? undefined : { ':current': version },
          }),
        );
      } catch (error) {
        if (isConditional(error)) return null;
        throw error;
      }
      return next;
    },
  };
  return {
    readBoard,
    documentsAt,
    saveDraft,
    publish,
    reset,
    history,
    profiles,
    close: () => sdk?.destroy(),
  };
}
