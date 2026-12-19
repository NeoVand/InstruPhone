import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.ttf': 'font/ttf',
  '.js': 'text/javascript',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.pcm': 'application/octet-stream',
  '.png': 'image/png',
  '.txt': 'text/plain',
}

export function appServer(production) {
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname
      const type = types[extname(path)] || (path === '/' && types['.html'])
      if (!type || !/^\/[a-zA-Z0-9._/-]*$/.test(path) || path.includes('..')) throw Error()
      const file =
        path === '/'
          ? 'index.html'
          : path.startsWith('/src/') || path === '/index.html'
            ? '.' + path
            : 'public' + path
      const data = await readFile(
        production ? 'dist/' + (path === '/' ? 'index.html' : path.slice(1)) : file,
      )
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      })
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
}
