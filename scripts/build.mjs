import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const result = await build({
  entryPoints: ['src/App.tsx'],
  bundle: true,
  write: false,
  outdir: 'dist',
  format: 'iife',
  target: ['chrome112', 'firefox119', 'safari17'],
  jsx: 'automatic',
  minify: true,
  metafile: true,
  legalComments: 'inline',
  charset: 'utf8',
  loader: { '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
})
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text.replaceAll('\r\n', '\n')
const css = result.outputFiles.find((f) => f.path.endsWith('.css')).text
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('Unsafe embedded assets')
const digest = createHash('sha256').update(js).digest('base64')
const icon = await readFile('assets/icon.png', 'base64')
const csp = `default-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; connect-src 'none'; script-src 'sha256-${digest}'; img-src data:; font-src data:; style-src 'unsafe-inline'`
// Data URLs (including fonts) can have zero attributed output bytes. Include their licenses too.
const modules = new Set()
for (const key of Object.keys(result.metafile.inputs)) {
  const name = key.match(/^node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+/u)?.[0]
  if (name) modules.add(name)
}
const notices = []
for (const folder of [...modules].sort()) {
  const name = (await readdir(folder)).find((n) => /^(licen[sc]e|copying|ofl)(\.txt|\.md)?$/i.test(n))
  if (!name) throw Error(`No license file for ${folder}`)
  notices.push(folder.slice(13) + '\n' + (await readFile(path.join(folder, name), 'utf8')).trim())
}
const thirdParty = notices.join('\n\n-------------------------\n\n') + '\n'
for (const font of ['@fontsource-variable/inter', '@fontsource/cmu-serif']) {
  if (!notices.some((text) => text.startsWith(font + '\n') && /copyright/i.test(text))) {
    throw Error(`Missing bundled font notice: ${font}`)
  }
}
const license = await readFile('LICENSE', 'utf8')
const licenses = `${license}\n${thirdParty}`.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Multi-Resolution Planning</title>
<link rel="icon" href="data:image/png;base64,${icon}"><style>${css}</style></head>
<body><div id="root"></div><noscript>Enable JavaScript locally to open the planner.</noscript><template id="third-party-licenses"><pre>${licenses}</pre></template><script>${js}</script></body></html>`
await mkdir('dist', { recursive: true })
await writeFile('dist/THIRD_PARTY_NOTICES.txt', thirdParty)
await writeFile('dist/index.html', page)
await copyFile('assets/icon.png', 'dist/icon.png')
console.log(
  `Built offline planner (${Math.ceil(Buffer.byteLength(page) / 1024)} KiB) with ${notices.length} dependency notices.`,
)
