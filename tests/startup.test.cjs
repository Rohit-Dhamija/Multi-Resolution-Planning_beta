'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { createWindowsStartup } = require('../electron/startup.cjs')

const name = 'Multi-Resolution Planning'
const appId = 'org.multiresolutionplanning.planner'
const local = 'C:\\Users\\Example User\\AppData\\Local'
const folder = `${local}\\Programs\\MultiResolutionPlanning`
const exe = `${folder}\\${name}.exe`
const item = { name: appId, path: exe, args: [], scope: 'user', enabled: true }

// No Electron imports, live profile reads, filesystem probes or registry operations.
function fixture({
  platform = 'win32',
  packaged = true,
  flag,
  env = { LOCALAPPDATA: local },
  execPath = exe,
  realpath = (file) => file,
  isFile = () => true,
  items = [],
} = {}) {
  const reads = []
  const writes = []
  const app = {
    isPackaged: packaged,
    commandLine: { hasSwitch: (value) => value === flag },
    getLoginItemSettings(options) {
      reads.push(options)
      return { launchItems: items, openAtLogin: items.length !== 0 }
    },
    setLoginItemSettings(options) {
      writes.push(options)
      items = options.openAtLogin ? [{ ...item, path: execPath }] : []
    },
  }
  const files = { realpathSync: { native: realpath }, statSync: (file) => ({ isFile: () => isFile(file) }) }
  const request = createWindowsStartup(app, appId, name, { platform, env, execPath }, files)
  return { request, app, reads, writes }
}

test('query is read-only; only explicit changes use the installed executable, without arguments', () => {
  for (const execPath of [exe, `${folder}-Desktop\\${name}.exe`]) {
    const { request, reads, writes } = fixture({ execPath })
    assert.deepEqual(reads, [])
    assert.equal(request(), 'off')
    assert.equal(request(false), 'off')
    assert.deepEqual(writes, [])
    assert.equal(request(true), 'on')
    assert.equal(request(), 'on')
    assert.equal(request(true), 'on')
    assert.equal(request(false), 'off')
    assert.equal(reads.length, 8) // Six requests plus a fresh read after each write.
    for (const options of reads) assert.deepEqual(options, { path: execPath, args: [] })
    assert.deepEqual(
      writes,
      [true, false].map((openAtLogin) => ({ name: appId, path: execPath, args: [], openAtLogin })),
    )
  }
})

test('development, automated runs, portable copies and redirected installs never query Windows', () => {
  for (const options of [
    { platform: 'darwin' },
    { platform: 'linux' },
    { packaged: false },
    { flag: 'user-data-dir' },
    { flag: 'test-type' },
    { env: { LOCALAPPDATA: local, NODE_ENV: 'test' } },
    { env: {} },
    { execPath: `D:\\Portable\\${name}.exe` },
    { execPath: `${folder}-other\\${name}.exe` },
    { execPath: `${folder}\\bin\\..\\${name}.exe` },
    { execPath: `${folder}\\Other.exe` },
    { isFile: (file) => file === exe },
    { isFile: (file) => file !== exe },
    { realpath: (file) => file.replace('Programs', 'Redirected') },
    { realpath: (file) => file.replace('Uninstall', 'Other') },
    {
      realpath: () => {
        throw new Error('not installed')
      },
    },
  ]) {
    const { request, reads, writes } = fixture(options)
    assert.equal(request(), 'unavailable')
    assert.equal(request(true), 'unavailable')
    assert.equal(request(false), 'unavailable')
    assert.deepEqual([reads, writes], [[], []])
  }
})

test('Startup Apps disabled state is never overridden, even on explicit requests', () => {
  const { request, writes } = fixture({ items: [{ ...item, enabled: false }] })
  assert.equal(request(), 'disabled')
  assert.equal(request(true), 'disabled')
  assert.equal(request(false), 'disabled')
  assert.deepEqual(writes, [])
})

test('foreign, ambiguous or malformed entries cannot be adopted or modified', () => {
  for (const items of [
    [{ ...item, name: 'Other' }],
    [{ ...item, path: 'D:\\Other.exe' }],
    [{ ...item, scope: 'machine' }],
    [{ ...item, args: ['--other'] }],
    [{ ...item, args: undefined }],
    [{ ...item, enabled: undefined }],
    [item, item],
  ]) {
    const { request, writes } = fixture({ items })
    assert.equal(request(), 'error')
    assert.equal(request(true), 'error')
    assert.equal(request(false), 'error')
    assert.deepEqual(writes, [])
  }
})

test('read/write failures and unchanged readback return error; a blocked registration reports disabled', () => {
  for (const items of [[], [item]]) {
    const { app, request } = fixture({ items })
    app.setLoginItemSettings = () => {}
    assert.equal(request(!items.length), 'error')
    app.setLoginItemSettings = () => {
      throw new Error('write denied')
    }
    assert.equal(request(!items.length), 'error')
  }
  const { app, request, writes } = fixture()
  app.getLoginItemSettings = () => {
    throw new Error('read denied')
  }
  assert.equal(request(true), 'error')
  app.getLoginItemSettings = () => ({ openAtLogin: true })
  assert.equal(request(false), 'error')
  assert.deepEqual(writes, [])
  app.getLoginItemSettings = () => ({ launchItems: writes.length ? [{ ...item, enabled: false }] : [] })
  assert.equal(request(true), 'disabled')
})

test('preload and main each reject unexpected arguments before IPC or native access', () => {
  const calls = []
  const { request, reads, writes } = fixture()
  let bridge
  vm.runInNewContext(fs.readFileSync(require.resolve('../electron/preload.cjs'), 'utf8'), {
    process: { isMainFrame: true },
    window: { addEventListener() {} },
    require: () => ({
      contextBridge: {
        exposeInMainWorld: (_, api) => {
          bridge = api
        },
      },
      ipcRenderer: {
        sendSync: (...args) => {
          calls.push(args)
          return 'off'
        },
      },
    }),
  })
  for (const args of [[undefined], [null], [0], ['true'], [{}], [true, '--extra'], [false, false]]) {
    assert.equal(bridge.windowsStartup(...args), 'error')
    assert.equal(request(...args), 'error')
  }
  assert.deepEqual([calls, reads, writes], [[], [], []])
  assert.equal(bridge.windowsStartup(), 'off')
  assert.equal(bridge.windowsStartup(false), 'off')
  assert.deepEqual(calls, [['planner:windowsStartup'], ['planner:windowsStartup', false]])
})
