'use strict'

const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('plannerDesktop', {
    load: () => ipcRenderer.sendSync('planner:load'),
    save: (json, recover = false, restore = false) =>
      typeof json === 'string'
        ? ipcRenderer.sendSync('planner:save', json, recover === true, restore === true)
        : 'Expected workspace text.',
    remind: (count, layer) =>
      Number.isSafeInteger(count) &&
      count > 0 &&
      (layer === undefined || ['vision', 'projects', 'monthly', 'daily'].includes(layer)) &&
      ipcRenderer.sendSync('planner:remind', count, layer) === true,
    dockTimer: (on) => typeof on === 'boolean' && ipcRenderer.sendSync('planner:dockTimer', on) === true,
    timerEnded: (wasFocus) =>
      typeof wasFocus === 'boolean' && ipcRenderer.sendSync('planner:timerEnded', wasFocus) === true,
    windowsStartup(...args) {
      if (args.length && (args.length !== 1 || typeof args[0] !== 'boolean')) return 'error'
      const status = ipcRenderer.sendSync('planner:windowsStartup', ...args)
      return ['on', 'off', 'disabled', 'unavailable'].includes(status) ? status : 'error'
    },
    exportFile(filename, content) {
      if (typeof filename !== 'string' || typeof content !== 'string')
        throw new Error('Expected a filename and text.')
      const result = ipcRenderer.sendSync('planner:export', filename, content)
      if (typeof result === 'string') throw new Error(result)
      return result
    },
  })

  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return
    if (event.key.toLowerCase() !== 'p') return
    event.preventDefault()
    if (!event.repeat) window.print()
  })
}
