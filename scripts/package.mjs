import { packager } from '@electron/packager'
import { execFileSync, spawnSync } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const { name, productName, version, main, description } = manifest
const appId = 'org.multiresolutionplanning.planner'
const installer = process.argv.includes('--installer')
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const release = resolve('release')
const filename = mac ? 'Multi-Resolution-Planning.dmg' : 'Multi-Resolution-Planning-Setup-x64.exe'

if (installer) {
  if (!mac && !windows) throw Error('Build installers on Windows or macOS.')
  if (existsSync(join(release, filename))) throw Error(`Move the existing ${filename} aside first.`)
  if (windows && spawnSync('makensis', ['/VERSION']).status !== 0) {
    throw Error('Windows installers require NSIS 3. Add makensis.exe to PATH and retry.')
  }
}

const work = await mkdtemp(join(tmpdir(), 'mrp-build-'))
try {
  const desktop = await packageDesktop()
  if (installer) {
    if (mac) await makeDmg(desktop)
    else await makeSetup(desktop)
    await mkdir(release, { recursive: true })
    await copyFile(join(work, filename), join(release, filename), constants.COPYFILE_EXCL)
    console.log('Installer:', join(release, filename))
  } else {
    console.log('Desktop app:', desktop)
  }
} finally {
  await rm(work, { recursive: true, force: true })
}

async function packageDesktop() {
  // Never package the repository or reuse an unpacked build for an installer.
  const stage = join(work, 'app')
  for (const folder of ['dist', 'electron']) await mkdir(join(stage, folder), { recursive: true })
  for (const file of [
    'dist/index.html',
    'dist/icon.png',
    'electron/main.cjs',
    'electron/preload.cjs',
    'electron/startup.cjs',
    'electron/storage.cjs',
  ]) {
    await copyFile(file, join(stage, file))
  }
  await writeFile(
    join(stage, 'package.json'),
    JSON.stringify({ name, productName, version, main, description, author: productName, private: true }),
  )
  const [desktop] = await packager({
    dir: stage,
    tmpdir: work,
    out: installer ? join(work, 'output') : release,
    name: productName,
    executableName: productName,
    appBundleId: appId,
    appVersion: version,
    icon: mac ? await macIcon() : windows ? resolve('assets/icon.ico') : undefined,
    extraResource: [resolve('LICENSE'), resolve('dist/THIRD_PARTY_NOTICES.txt')],
    afterExtract: mac ? [keepMacLicenses] : [],
    osxSign: mac && {
      identity: '-',
      identityValidation: false,
      preEmbedProvisioningProfile: false,
      preAutoEntitlements: false,
      optionsForFile: () => ({ timestamp: 'none', hardenedRuntime: false }),
      continueOnError: false,
    },
    electronVersion: manifest.devDependencies.electron,
    asar: true,
    prune: false,
    platform: process.platform,
    arch: installer ? (mac ? 'universal' : 'x64') : process.arch,
    overwrite: false,
  })
  if (!desktop) throw Error('No output. Move any existing packaged build aside first.')
  return desktop
}

async function macIcon() {
  const set = join(work, 'icon.iconset')
  const icon = join(work, 'icon.icns')
  await mkdir(set)
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale)
      const file = join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`)
      execFileSync('sips', ['-z', pixels, pixels, 'assets/icon.png', '--out', file])
    }
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', icon])
  return icon
}

// A drag into Applications only copies the .app, not its siblings on the disk image.
async function keepMacLicenses({ buildPath }) {
  const resources = join(buildPath, 'Electron.app', 'Contents', 'Resources')
  await copyFile(join(buildPath, 'LICENSE'), join(resources, 'LICENSE.electron.txt'))
  await copyFile(join(buildPath, 'LICENSES.chromium.html'), join(resources, 'LICENSES.chromium.html'))
}

async function makeDmg(desktop) {
  const app = join(desktop, `${productName}.app`)
  execFileSync('lipo', [join(app, 'Contents', 'MacOS', productName), '-verify_arch', 'arm64', 'x86_64'])
  // Show only the app and its drop target. All notices travel inside the signed app.
  const image = join(work, 'image')
  await mkdir(image)
  await rename(app, join(image, `${productName}.app`))
  await symlink('/Applications', join(image, 'Applications'))
  execFileSync(
    'hdiutil',
    ['create', '-volname', productName, '-srcfolder', image, '-format', 'UDZO', join(work, filename)],
    { stdio: 'inherit' },
  )
}

async function makeSetup(desktop) {
  // One immutable manifest for install, rollback and removal. Never trust a list on the target disk.
  const files = []
  const folders = []
  for (const entry of await readdir(desktop, { recursive: true, withFileTypes: true })) {
    const path = relative(desktop, join(entry.parentPath, entry.name))
    if (path.includes('$') || entry.isSymbolicLink()) throw Error(`Unexpected installer path: ${path}`)
    if (entry.isDirectory()) folders.push(path)
    else if (path !== `${productName}.exe`) files.push(path)
  }
  const manifest = [
    '!macro PayloadFiles action',
    ...files.sort().map((file) => `!insertmacro \${action} "${file}"`),
    '!macroend',
    '!macro PayloadFolders action',
    ...folders
      .sort()
      .reverse()
      .map((folder) => `!insertmacro \${action} "${folder}"`),
    '!macroend',
  ]
  await writeFile(join(work, 'payload.nsh'), manifest.join('\n') + '\n')
  await copyFile('assets/icon.ico', join(work, 'icon.ico'))
  execFileSync(
    'makensis',
    [
      '/NOCD',
      '/V2',
      `/DAPP_ID=${appId}`,
      `/DNAME=${productName}`,
      `/DVERSION=${version}`,
      `/DPAYLOAD=${relative(work, desktop)}`,
      `/DOUTPUT=${filename}`,
      resolve('scripts/windows.nsi'),
    ],
    { cwd: work, stdio: 'inherit' },
  )
}
