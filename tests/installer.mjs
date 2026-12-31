// Exercise real NSIS file moves and .lnk ownership, with a tiny fake planner.
// All paths are temporary and the registry is replaced with a local INI file.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

assert.equal(process.platform, 'win32')
const root = fs.mkdtempSync(join(tmpdir(), 'planner setup test '))
assert.doesNotMatch(root, /[$"\r\n]/)
const menu = join(root, 'menu')
const dir = join(root, 'MultiResolutionPlanning')
const name = 'Fixture Planner'
const link = join(menu, name + '.lnk')
const altLink = join(menu, name + ' (Desktop 1).lnk')
const launch = join(root, 'launched')
const ini = join(root, 'registry.ini')
const exe = join(dir, name + '.exe')
const fixture = join(root, 'payload')
const run = (command, args) => execFileSync(command, args, { cwd: root, timeout: 30000, stdio: 'inherit' })
function compile(file, source) {
  fs.writeFileSync(join(root, file), source)
  run('makensis', ['/V2', '/NOCD', file])
}

fs.mkdirSync(menu)
fs.mkdirSync(join(fixture, 'resources'), { recursive: true })
fs.copyFileSync('assets/icon.ico', join(root, 'icon.ico'))
fs.writeFileSync(
  join(root, 'payload.nsh'),
  `!macro PayloadFiles action
!insertmacro \${action} "resources\\sample.txt"
!macroend
!macro PayloadFolders action
!insertmacro \${action} "resources"
!macroend
`,
)
compile(
  'stub.nsi',
  `Unicode true
RequestExecutionLevel user
SilentInstall silent
OutFile "payload\\${name}.exe"
Section
  FileOpen $0 "${launch}" w
  FileWrite $0 "opened"
  FileClose $0
SectionEnd
`,
)
const template = fs
  .readFileSync('scripts/windows.nsi', 'utf8')
  .replace(/^!define BASE .*$/m, `!define BASE "${root}"`)
  .replace(/^!define MENU .*$/m, `!define MENU "${menu}"`)
  .replace(/^!define KEY .*$/m, '!define KEY "Install"')
  .replace(/^!define RUNKEY .*$/m, '!define RUNKEY "Startup"')
  // Windows strips the outer pair of quotes on ReadINIStr, unlike ReadRegStr.
  .replace(/("UninstallString" ')(".*")'/, `$1"$2"'`)
  .replace(/ReadReg(?:Str|DWORD) (\$\w+) HKCU/g, `ReadINIStr $1 "${ini}"`)
  .replace(/WriteReg(?:Str|DWORD) HKCU/g, `WriteINIStr "${ini}"`)
  .replaceAll('DeleteRegKey HKCU', `DeleteINISec "${ini}"`)
  .replaceAll('DeleteRegValue HKCU', `DeleteINIStr "${ini}"`)
assert.doesNotMatch(
  template,
  /\$(?:LOCALAPPDATA|APPDATA|SMPROGRAMS|DESKTOP)|\bHK[A-Z]+\b|(?:Read|Write|Delete)Reg/i,
)
assert.ok(template.includes(`!define BASE "${root}"`) && template.includes(`!define MENU "${menu}"`))
function setup(version, body = template) {
  fs.writeFileSync(join(fixture, 'resources/sample.txt'), version)
  compile(
    'setup.nsi',
    `!define NAME "${name}"
!define APP_ID "fixture"
!define VERSION "${version}"
!define OUTPUT "PlannerFixture.exe"
!define PAYLOAD "payload"
${body}`,
  )
  return join(root, 'PlannerFixture.exe')
}
function uninstall(target) {
  execFileSync(join(target, 'Uninstall.exe'), ['/S', `_?=${target}`], {
    cwd: root,
    timeout: 10000,
    windowsVerbatimArguments: true,
  })
}
async function expectLaunch() {
  for (let i = 0; i < 100 && !fs.existsSync(launch); i++) await wait(50)
  assert.equal(fs.readFileSync(launch, 'utf8'), 'opened')
  fs.unlinkSync(launch)
}
const sample = join(dir, 'resources/sample.txt')
const getVersion = () => fs.readFileSync(sample, 'utf8')
const userFile = join(dir, 'resources/keep.txt')
try {
  // An unreadable link or shortcut from another build must never be removed.
  fs.writeFileSync(link, 'unrelated shortcut')
  run(setup('1.0.0'), [])
  await expectLaunch()
  assert.equal(getVersion(), '1.0.0')
  assert.ok(fs.existsSync(altLink))
  assert.equal(fs.readFileSync(link, 'utf8'), 'unrelated shortcut')
  fs.writeFileSync(userFile, 'keep')
  fs.appendFileSync(ini, `\r\n[Startup]\r\nfixture=""${exe}""\r\n`)
  fs.unlinkSync(sample)
  run(setup('1.0.0'), [])
  assert.equal(getVersion(), '1.0.0')
  assert.equal(fs.readdirSync(menu).length, 2)
  console.log('PASS: fresh launch, conflicting shortcut, registration, same-version repair')

  const fail = template.replace(
    '!insertmacro AllFiles ReplaceFile',
    '!insertmacro AllFiles ReplaceFile\n  Goto rollback',
  )
  assert.notEqual(fail, template)
  const broken = setup('1.0.1', fail)
  assert.throws(
    () => run(broken, ['/S']),
    (error) => error.status === 2,
  )
  assert.equal(getVersion(), '1.0.0')
  assert.ok(fs.existsSync(exe))
  run(setup('1.0.1'), ['/S'])
  assert.equal(getVersion(), '1.0.1')
  assert.equal(fs.readFileSync(userFile, 'utf8'), 'keep')
  assert.ok(!fs.existsSync(launch))
  assert.match(fs.readFileSync(ini, 'utf8'), /fixture=/)
  uninstall(dir)
  assert.doesNotMatch(fs.readFileSync(ini, 'utf8'), /fixture=/)
  assert.equal(fs.readFileSync(userFile, 'utf8'), 'keep')
  assert.ok(!fs.existsSync(exe) && !fs.existsSync(altLink))
  assert.equal(fs.readFileSync(link, 'utf8'), 'unrelated shortcut')
  console.log('PASS: rollback, upgrade without launch, uninstall keeps unrelated files and shortcuts')

  // Select the proposed alternate location in a silent fixture, not in the real installer.
  const alternate = template.replace('/SD IDNO IDYES', '/SD IDYES IDYES')
  assert.notEqual(alternate, template)
  run(setup('1.0.2', alternate), ['/S'])
  const second = dir + '-Desktop'
  assert.ok(fs.existsSync(join(second, name + '.exe')))
  assert.equal(fs.readFileSync(userFile, 'utf8'), 'keep')
  assert.ok(!fs.existsSync(launch))
  fs.writeFileSync(altLink, 'different app')
  fs.appendFileSync(ini, '\r\n[Startup]\r\nfixture=unrelated\r\n')
  uninstall(second)
  assert.match(fs.readFileSync(ini, 'utf8'), /fixture=unrelated/)
  assert.equal(fs.readFileSync(altLink, 'utf8'), 'different app')
  console.log('PASS: alternate folder, silent first install, foreign shortcut and startup entry retained')

  // A legacy installation has no shortcut index. Simulate the actual conflict:
  // the standard shortcut points to a working executable outside the install.
  fs.unlinkSync(link)
  fs.unlinkSync(altLink)
  compile(
    'prior.nsi',
    `Unicode true
RequestExecutionLevel user
SilentInstall silent
OutFile "PriorBuild.exe"
Section
  CreateShortcut "${link}" "${fixture}\\${name}.exe"
  WriteINIStr "${ini}" "Install" "InstallLocation" "${dir}"
  WriteINIStr "${ini}" "Install" "DisplayVersion" "1.0.0"
  WriteINIStr "${ini}" "Install" "UninstallString" '""${dir}\\Uninstall.exe""'
SectionEnd`,
  )
  run(join(root, 'PriorBuild.exe'), [])
  const original = fs.readFileSync(link)
  fs.copyFileSync(join(fixture, name + '.exe'), exe)
  fs.writeFileSync(join(dir, 'Uninstall.exe'), 'must not be invoked')
  run(setup('1.0.1'), ['/S'])
  assert.equal(getVersion(), '1.0.1')
  assert.ok(fs.existsSync(altLink))
  uninstall(dir)
  assert.deepEqual(fs.readFileSync(link), original)
  assert.ok(!fs.existsSync(altLink))
  assert.equal(fs.readFileSync(userFile, 'utf8'), 'keep')
  console.log('PASS: legacy upgrade with a working shortcut to a different executable')
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
