import { mkdir, readFile, readdir, copyFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'

const digest = createHash('sha256')
const files = []
for (const path of ['index.html', 'src', 'public']) {
  const entries =
    path === 'index.html'
      ? [path]
      : (await readdir(path, { recursive: true, withFileTypes: true }))
          .filter((e) => e.isFile())
          .map((e) => e.parentPath + '/' + e.name)
  for (const source of entries.sort()) {
    const file = source.replace(/^public\//, '')
    await mkdir(dirname('dist/' + file), { recursive: true })
    await copyFile(source, 'dist/' + file)
    digest.update(file).update(await readFile(source))
    files.push('/' + file)
  }
}
const html = (await readFile('index.html', 'utf8')).replace(
  '<head>',
  '<head>\n  <meta name="offline" content="enabled">',
)
await writeFile('dist/index.html', html)
digest.update(html)
const worker = await readFile('offline.js', 'utf8')
const version = digest.update(worker).digest('hex').slice(0, 12)
const config = { cache: 'instruphone-' + version, urls: files.filter((url) => !url.endsWith('.txt')) }
await writeFile('dist/offline.js', 'const config = ' + JSON.stringify(config) + '\n' + worker)
console.log('InstruPhone ' + version + ' built in dist/')
