'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createStorage } = require('../electron/storage.cjs')

const first = '{\n  "version": 1, "note": "café", "source": "\\\\input{example}"\n}\n'
const second = '{"version":1,"note":"second"}'
const third = '{"version":1,"note":"third"}'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-storage-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const directory = path.join(root, 'profile')
  const file = path.join(directory, 'workspace.json')
  const backup = path.join(directory, 'workspace.previous.json')
  return { root, directory, file, backup, store: createStorage(directory) }
}

test('empty profile: read is non-destructive and first save round-trips verbatim', (t) => {
  const { directory, file, store } = fixture(t)
  assert.deepEqual(store.load(), { data: null, path: file })
  assert.equal(fs.existsSync(directory), false)
  assert.equal(store.save(first), null)
  assert.deepEqual(createStorage(directory).load(), { data: first, path: file })
  assert.deepEqual(fs.readdirSync(directory), ['workspace.json'])
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0)
})

test('a valid primary still includes the previous raw workspace; duplicate saves do not rotate', (t) => {
  const { directory, file, store } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  assert.equal(store.save(second), null)
  assert.deepEqual(createStorage(directory).load(), { path: file, data: second, recovery: first })
  assert.equal(store.save(third), null)
  assert.deepEqual(store.load(), { path: file, data: third, recovery: second })
})

for (const [version, restore, target = 4] of [
  [1, false],
  [2, false],
  [3, false],
  [4, true],
  [3, true],
  [2, true],
  [4, false, 5],
  [4, true, 5],
  [5, true, 5],
]) {
  const reason = restore ? 'restore' : 'upgrade'
  const current = `{\r\n  "version": ${version}, "note": "café"\r\n}\r\n`
  const next = `{"version":${target},"note":"replacement"}`
  const prefix = `workspace.before-${reason}-`

  function existingProfile(t) {
    const profile = fixture(t)
    fs.mkdirSync(profile.directory)
    fs.writeFileSync(profile.backup, first)
    fs.writeFileSync(profile.file, current)
    assert.equal(profile.store.load().data, current)
    return profile
  }

  test(`${reason} from v${version} to v${target} retains the exact current bytes across later autosaves`, (t) => {
    const { directory, file, backup, store } = existingProfile(t)
    assert.equal(store.save(next, false, restore), null)
    assert.deepEqual(fs.readFileSync(backup), Buffer.from(current))
    assert.equal(fs.readFileSync(file, 'utf8'), next)
    assert.equal(store.save(next), null)
    assert.equal(createStorage(directory).load().data, next)
    assert.equal(store.save(`{"version":${target},"note":"later"}`), null)
    assert.equal(fs.readFileSync(backup, 'utf8'), next)
    const retained = fs.readdirSync(directory).filter((name) => name.startsWith('workspace.before-'))
    assert.equal(retained.length, 1)
    assert.ok(retained[0].startsWith(prefix))
    assert.deepEqual(fs.readFileSync(path.join(directory, retained[0])), Buffer.from(current))
  })

  test(`${reason} from v${version} to v${target} stops before rotation if the retained copy cannot be saved`, (t) => {
    const { directory, file, store } = existingProfile(t)
    const rename = fs.renameSync
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (path.basename(to).startsWith(prefix)) throw new Error('safety copy failed')
      rename(from, to)
    })
    assert.match(store.save(next, false, restore), /safety copy failed/)
    assert.deepEqual(store.load(), { path: file, data: current, recovery: first })
    assert.deepEqual(fs.readdirSync(directory).sort(), ['workspace.json', 'workspace.previous.json'])
  })
}

test('reject invalid saves without modifying either copy', (t) => {
  const { file, store } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  for (const invalid of [
    null,
    { version: 1 },
    '',
    '{',
    'null',
    '[]',
    '{}',
    '{"version":"1"}',
    '{"version":0}',
    '{"version":3.5}',
    '{"version":6}',
  ]) {
    assert.equal(typeof store.save(invalid), 'string')
    assert.deepEqual(store.load(), { path: file, data: second, recovery: first })
  }
})

for (const version of [4, 5, 6]) {
  test(`v${version} cannot be downgraded by save, restore or recovery`, (t) => {
    const { directory, file, backup, store } = fixture(t)
    const current = `{"version":${version}}`
    const older = `{"version":${version - 1}}`
    fs.mkdirSync(directory)
    fs.writeFileSync(file, current)
    fs.writeFileSync(backup, older)
    const loaded = store.load()
    assert.equal(loaded.data, version <= 5 ? current : null)
    assert.equal(!!loaded.error, version > 5)
    assert.equal(loaded.recovery, older)
    assert.match(store.save(older), /downgrade/)
    assert.match(store.save(older, false, true), /downgrade/)
    assert.match(store.save(older, true), /downgrade/)
    assert.equal(fs.readFileSync(file, 'utf8'), current)
    assert.equal(fs.readFileSync(backup, 'utf8'), older)
    assert.deepEqual(fs.readdirSync(directory).sort(), ['workspace.json', 'workspace.previous.json'])
  })
}

for (const [reason, damaged] of [
  ['truncated JSON', Buffer.from('{"version":1,')],
  ['invalid UTF-8', Buffer.from('{"version":1,"note":"\xff"}', 'latin1')],
]) {
  test(`${reason}: no silent overwrite, and explicit recovery preserves the original bytes`, (t) => {
    const { directory, file, backup, store } = fixture(t)
    assert.equal(store.save(first), null)
    assert.equal(store.save(second), null)
    fs.writeFileSync(file, damaged)
    assert.equal(typeof store.save(third), 'string')
    const reopened = createStorage(directory)
    assert.equal(typeof reopened.save(third), 'string')
    const result = reopened.load()
    assert.equal(result.data, null)
    assert.ok(result.error)
    assert.equal(result.path, file)
    assert.equal(result.recovery, first)
    assert.equal(typeof reopened.save('{"version":4}'), 'string')
    assert.deepEqual(fs.readFileSync(file), damaged)
    assert.equal(fs.readFileSync(backup, 'utf8'), first)
    assert.equal(reopened.save(result.recovery, true), null)
    assert.equal(fs.readFileSync(file, 'utf8'), first)
    assert.equal(fs.readFileSync(backup, 'utf8'), first)
    const preserved = fs.readdirSync(directory).filter((name) => name.startsWith('workspace.damaged-'))
    assert.equal(preserved.length, 1)
    assert.deepEqual(fs.readFileSync(path.join(directory, preserved[0])), damaged)
  })
}

test('missing primary with a backup is not mistaken for a new workspace', (t) => {
  const { file, store } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  fs.unlinkSync(file)
  const result = store.load()
  assert.equal(result.data, null)
  assert.ok(result.error)
  assert.equal(result.recovery, first)
  assert.equal(fs.existsSync(file), false)
})

test('corruption without a backup reports an error, not an empty workspace', (t) => {
  const { file, store } = fixture(t)
  assert.equal(store.save(first), null)
  fs.writeFileSync(file, '')
  const result = store.load()
  assert.equal(result.data, null)
  assert.ok(result.error)
  assert.equal(result.recovery, undefined)
  assert.equal(fs.readFileSync(file, 'utf8'), '')
})

test('a damaged backup cannot hide a good primary and is preserved before rotation', (t) => {
  const { directory, backup, store } = fixture(t)
  assert.equal(store.save(first), null)
  fs.writeFileSync(backup, 'broken')
  const result = store.load()
  assert.equal(result.data, first)
  assert.equal(result.recovery, undefined)
  assert.equal(store.save(second), null)
  assert.equal(store.load().recovery, first)
  const retained = fs.readdirSync(directory).find((name) => name.startsWith('workspace.damaged-'))
  assert.ok(retained)
  assert.equal(fs.readFileSync(path.join(directory, retained), 'utf8'), 'broken')
})

test('external edits are not overwritten by a stale session', (t) => {
  const { file, store } = fixture(t)
  assert.equal(store.save(first), null)
  fs.writeFileSync(file, second)
  assert.equal(typeof store.save(third), 'string')
  assert.equal(fs.readFileSync(file, 'utf8'), second)
  assert.equal(store.load().data, second)
  assert.equal(store.save(third), null)
  assert.equal(store.load().recovery, second)
})

test('a schema rejection never overwrites the good previous copy, even if recovery fails', (t) => {
  const { file, store, backup } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  fs.writeFileSync(file, '{"version":1,"notAWorkspace":true}')
  const rejected = store.load().data
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file) throw Error('write locked')
    rename(from, to)
  })
  assert.match(store.save(first, true), /write locked/)
  assert.equal(fs.readFileSync(file, 'utf8'), rejected)
  assert.equal(fs.readFileSync(backup, 'utf8'), first)
})

test('must reload after a failed initial read before restoring over an unseen primary', (t) => {
  const { file, store } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  const read = fs.readFileSync
  const mock = t.mock.method(fs, 'readFileSync', (path, opts) => {
    if (path === file) throw Error('locked')
    return read(path, opts)
  })
  assert.equal(store.load().recovery, first)
  mock.mock.restore()
  assert.match(store.save(first, true), /Retry/)
  assert.equal(store.load().data, second)
})

test('an external write during flush is not replaced', (t) => {
  const { file, store } = fixture(t)
  assert.equal(store.save(first), null)
  const sync = fs.fsyncSync
  t.mock.method(
    fs,
    'fsyncSync',
    (fd) => {
      sync(fd)
      fs.writeFileSync(file, second)
    },
    { times: 1 },
  )
  assert.match(store.save(third), /changed/)
  assert.equal(fs.readFileSync(file, 'utf8'), second)
})

test('failed fsync leaves both originals in place and cleans temporary output', (t) => {
  const { directory, file, store } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  t.mock.method(fs, 'fsyncSync', () => {
    throw new Error('flush failed')
  })
  assert.match(store.save(third), /flush failed/)
  assert.deepEqual(store.load(), { path: file, data: second, recovery: first })
  assert.deepEqual(fs.readdirSync(directory).sort(), ['workspace.json', 'workspace.previous.json'])
})

test('failed backup replacement aborts the primary rename', (t) => {
  const { directory, file, backup, store } = fixture(t)
  assert.equal(store.save(first), null)
  assert.equal(store.save(second), null)
  t.mock.method(fs, 'renameSync', (from, to) => {
    assert.equal(path.dirname(from), directory)
    assert.equal(to, backup)
    throw new Error('rename failed')
  })
  assert.match(store.save(third), /rename failed/)
  assert.deepEqual(store.load(), { path: file, data: second, recovery: first })
  assert.deepEqual(fs.readdirSync(directory).sort(), ['workspace.json', 'workspace.previous.json'])
})

test('a workspace link cannot be used to read or overwrite another file', (t) => {
  const { root, directory, file, store } = fixture(t)
  const outside = path.join(root, 'outside.json')
  fs.mkdirSync(directory)
  fs.writeFileSync(outside, first)
  try {
    fs.linkSync(outside, file)
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS'].includes(error.code)) return t.skip('Hardlinks unavailable')
    throw error
  }
  const result = store.load()
  assert.ok(result.error)
  assert.equal(result.data, null)
  assert.equal(typeof store.save(second), 'string')
  assert.equal(fs.readFileSync(outside, 'utf8'), first)
})
