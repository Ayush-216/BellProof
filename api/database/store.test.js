import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import request from 'supertest'
import { createApp } from '../testIdentity.js'
import { openStore } from './store.js'

function example(name) {
  return JSON.parse(readFileSync(new URL('../../data/fixtures/' + name + '.json', import.meta.url)))
}

const baseline = example('board-1054')
const preview = example('preview-1056')
const updated = example('board-1056')

function databasePath(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bellproof-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'database', 'test.sqlite')
}

test('two restarts keep the baseline and one seed event', t => {
  const path = databasePath(t)
  for (let i = 0; i < 3; i++) {
    const store = openStore(path)
    try {
      assert.deepEqual(store.readBoard(), baseline)
      assert.equal(store.history().length, 1)
      assert.deepEqual(store.documentsAt(1).map(d => d.id), ['1054'])
    } finally {
      store.close()
    }
  }
})

test('draft stays private, survives restart and becomes visible through GET only after publish', async t => {
  const path = databasePath(t)
  const first = openStore(path)
  const draft = first.saveDraft(preview)
  first.close()

  const store = openStore(path)
  try {
    const app = createApp({ readBoard: store.readBoard, source: 'sqlite' })
    const get = () => request(app).get('/api/board').set('X-Demo-Role', 'parent')
    await get().expect('X-Board-Source', 'sqlite').expect(200, baseline)
    store.publish({ ...draft, actor: 'admin-A', board: baseline })
    await get().expect(200, updated)
  } finally {
    store.close()
  }

  const reopened = openStore(path)
  try {
    assert.deepEqual(reopened.readBoard(), updated)
    assert.deepEqual(reopened.documentsAt(2).map(d => d.id), ['1054', '1056'])
    assert.equal(reopened.history()[1].actor, 'admin-A')
  } finally {
    reopened.close()
  }
})

test('two connections cannot overwrite a publication or forge a newer revision', t => {
  const path = databasePath(t)
  const first = openStore(path)
  const second = openStore(path)
  try {
    const a = first.saveDraft(preview)
    const b = second.saveDraft(preview)
    first.publish({ ...a, actor: 'admin-A' })
    for (const draft of [a, b, { ...b, baseRevision: 2 }]) {
      assert.throws(() => second.publish({ ...draft, actor: 'admin-B' }), { code: 'STALE_DRAFT' })
    }
    assert.throws(() => second.saveDraft(preview), { code: 'STALE_DRAFT' })
    assert.equal(second.history().length, 2)
    assert.deepEqual(second.readBoard(), updated)
  } finally {
    first.close()
    second.close()
  }
})

test('failure at the audit insert rolls back the board and document, allowing retry', () => {
  const store = openStore(':memory:')
  try {
    const draft = store.saveDraft(preview)
    assert.throws(() => store.publish({ ...draft, actor: '' }), /CHECK constraint/)
    assert.deepEqual(store.readBoard(), baseline)
    assert.equal(store.documentsAt(2).length, 1)
    assert.equal(store.history().length, 1)
    assert.deepEqual(store.publish({ ...draft, actor: 'admin' }), updated)
  } finally {
    store.close()
  }
})

test('reset starts a new timeline, preserves history and invalidates old drafts', () => {
  const store = openStore(':memory:')
  try {
    store.publish({ ...store.saveDraft(preview), actor: 'admin' })
    const next = store.saveDraft(example('preview-1071'))
    assert.deepEqual(store.reset('admin'), { ...baseline, revision: 3 })
    assert.throws(() => store.publish({ ...next, actor: 'admin' }), { code: 'STALE_DRAFT' })
    assert.deepEqual(store.documentsAt(3).map(d => d.id), ['1054'])
    assert.equal(store.documentsAt(2).length, 2)
    const replay = store.saveDraft({ ...preview, baseRevision: 3 })
    assert.equal(store.publish({ ...replay, actor: 'admin' }).revision, 4)
    assert.deepEqual(store.history().map(e => e.action), ['seed', 'publish', 'reset', 'publish'])
  } finally {
    store.close()
  }
})

test('rejects unresolved document issues, unknown drafts and duplicate circulars', () => {
  const store = openStore(':memory:')
  try {
    assert.throws(() => store.saveDraft({ ...preview, issues: ['Missing date'] }), { code: 'REVIEW_REQUIRED' })
    assert.throws(() => store.publish({ draftId: 'missing', baseRevision: 1, actor: 'admin' }), { code: 'DRAFT_NOT_FOUND' })
    store.publish({ ...store.saveDraft(preview), actor: 'admin' })
    assert.throws(() => store.saveDraft({ ...preview, baseRevision: 2 }), { code: 'OUT_OF_ORDER' })
  } finally {
    store.close()
  }
})
