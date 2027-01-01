'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const latestVersion = 5
const newerFormat = 'This workspace uses a newer format. Open it with a newer version of the planner.'

// The renderer owns the full schema. Never reserialize or execute its contents.
function workspaceVersion(json) {
  if (typeof json !== 'string' || !json.isWellFormed()) throw new Error('Expected UTF-8 workspace text.')
  let value
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('The workspace is not valid JSON.')
  }
  if (!Number.isInteger(value?.version) || value.version < 1) {
    throw new Error('Expected a workspace object with a positive integer version.')
  }
  return value.version
}

function readCopy(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return { bytes: null, data: null }
  if (!stat.isFile() || stat.nlink > 1)
    throw new Error('Workspace storage cannot use links or non-regular files.')
  const bytes = fs.readFileSync(file, { flag: fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) })
  try {
    const data = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    const version = workspaceVersion(data)
    if (version > latestVersion) return { bytes, version, data: null, error: newerFormat }
    return { bytes, data, version }
  } catch (error) {
    return { bytes, data: null, error: error.message }
  }
}

// The temp lives beside the destination, so replacing it never crosses volumes.
function writeAtomic(file, data, beforeReplace) {
  const temp = path.join(path.dirname(file), `.planner-${randomUUID()}.tmp`)
  const fd = fs.openSync(temp, 'wx', 0o600)
  try {
    try {
      fs.writeFileSync(fd, data)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    beforeReplace?.()
    fs.renameSync(temp, file)
  } catch (error) {
    fs.rmSync(temp, { force: true })
    throw error
  }
}

function createStorage(directory) {
  const file = path.join(directory, 'workspace.json')
  const previous = path.join(directory, 'workspace.previous.json')
  let observed
  let unreadable = false

  function load() {
    const result = { data: null, path: file }
    observed = undefined
    unreadable = false
    try {
      const current = readCopy(file)
      observed = current.bytes
      result.data = current.data
      if (current.error) result.error = current.error
    } catch (error) {
      unreadable = true
      result.error = error.message
    }

    // Read independently: even a parseable current file can fail renderer validation.
    try {
      const backup = readCopy(previous)
      if (backup.data !== null) result.recovery = backup.data
      if (result.data === null && backup.bytes !== null) {
        result.error ??= backup.error || 'The workspace is missing, but a previous copy is available.'
      }
    } catch (error) {
      if (result.data === null) result.error ??= error.message
    }
    return result
  }

  function retain(reason, bytes) {
    writeAtomic(path.join(directory, `workspace.${reason}-${randomUUID()}.json`), bytes)
  }

  function save(json, recover = false, restore = false) {
    try {
      if (unreadable) throw new Error('The original could not be read. Retry opening it before saving.')
      const version = workspaceVersion(json)
      if (version > latestVersion) throw new Error(newerFormat)
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
      const current = readCopy(file)
      if (current.version > version) throw new Error('Cannot downgrade the workspace on disk.')
      if (current.error && !recover) throw new Error(current.error)
      if (current.data === json) {
        if (restore) retain('before-restore', current.bytes)
        observed = current.bytes
        return null // A repeated autosave must not displace the previous version.
      }
      // Don't overwrite an unexpected change or corruption during an autosave.
      // After a load error, the UI can explicitly recover; keep the original bytes.
      const checkUnchanged = (copy) => {
        const unchanged = copy.bytes === null ? observed == null : observed && copy.bytes.equals(observed)
        if (!unchanged) {
          throw new Error('The workspace changed on disk. Reopen it before saving.')
        }
      }
      checkUnchanged(current)
      const bytes = Buffer.from(json, 'utf8')
      writeAtomic(file, bytes, () => {
        if (current.bytes !== null) {
          // Even structurally valid JSON can be rejected by the UI's workspace schema.
          if (recover) retain('damaged', current.bytes)
          else {
            // Keep one raw copy outside rotation, even when a restore also upgrades the format.
            if (restore) retain('before-restore', current.bytes)
            else if (current.version < version) retain('before-upgrade', current.bytes)
            const backup = readCopy(previous)
            if (backup.error) retain('damaged', backup.bytes)
            if (backup.data !== current.data) writeAtomic(previous, current.bytes)
          }
        }
        checkUnchanged(readCopy(file))
      })
      observed = bytes
      return null
    } catch (error) {
      return error.message
    }
  }

  return { load, save }
}

module.exports = { createStorage, writeAtomic }
