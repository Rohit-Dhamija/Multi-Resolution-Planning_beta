'use strict'

const fs = require('node:fs')
const path = require('node:path').win32

function isolatedLaunch(app, runtime = process) {
  return (
    !app.isPackaged ||
    app.commandLine.hasSwitch('user-data-dir') ||
    app.commandLine.hasSwitch('test-type') ||
    runtime.env.NODE_ENV === 'test'
  )
}

function samePath(a, b) {
  return typeof a === 'string' && a.toLowerCase() === b.toLowerCase()
}

// Packaging alone also matches unpacked copies. Require the installer layout,
// rejecting redirected directories or files as well as lookalike paths.
function installed(name, { execPath, env }, files) {
  const root = env.LOCALAPPDATA
  if (!/^[a-z]:\\/i.test(root)) return false
  const folders = ['MultiResolutionPlanning', 'MultiResolutionPlanning-Desktop']
  if (!folders.some((folder) => samePath(execPath, path.join(root, 'Programs', folder, `${name}.exe`))))
    return false
  try {
    return [execPath, path.join(path.dirname(execPath), 'Uninstall.exe')].every(
      (file) => samePath(files.realpathSync.native(file), file) && files.statSync(file).isFile(),
    )
  } catch {
    return false
  }
}

function createWindowsStartup(app, appId, name, runtime = process, files = fs) {
  const eligible = runtime.platform === 'win32' && !isolatedLaunch(app, runtime)
  const command = { path: runtime.execPath, args: [] }

  function read() {
    const { launchItems, openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings(command)
    // Aggregate flags can include another name, scope or command line. Never
    // overwrite a conflicting entry or bypass a Windows Startup Apps decision.
    const matches = launchItems.filter(
      (item) => item.name.toLowerCase() === appId.toLowerCase() || samePath(item.path, command.path),
    )
    if (!matches.length) return openAtLogin || executableWillLaunchAtLogin ? 'error' : 'off'
    const [item] = matches
    if (
      matches.length !== 1 ||
      item.name !== appId ||
      item.scope !== 'user' ||
      !samePath(item.path, command.path) ||
      !Array.isArray(item.args) ||
      item.args.length !== 0 ||
      typeof item.enabled !== 'boolean'
    )
      return 'error'
    return item.enabled ? 'on' : 'disabled'
  }

  return (...args) => {
    if (args.length && (args.length !== 1 || typeof args[0] !== 'boolean')) return 'error'
    if (!eligible || !installed(name, runtime, files)) return 'unavailable'
    try {
      const current = read()
      const desired = args[0] ? 'on' : 'off'
      if (!args.length || current === desired || current === 'disabled' || current === 'error') return current
      app.setLoginItemSettings({ ...command, name: appId, openAtLogin: args[0] })
      const actual = read()
      return actual === desired || actual === 'disabled' ? actual : 'error'
    } catch {
      return 'error'
    }
  }
}

module.exports = { createWindowsStartup, isolatedLaunch }
