#!/usr/bin/env node
/**
 * Local static server for the exported PWA (apps/mobile/dist).
 * Mirrors the production headers (COOP/COEP for the SQLite WASM, immutable
 * caching for hashed assets, SPA fallback) so the build can be smoke-tested
 * before deploying. Not for production use.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist');
const port = Number(process.env.PORT ?? 8080);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (pathname === '/') pathname = '/index.html';

    let filePath = normalize(join(dist, pathname));
    if (!filePath.startsWith(dist)) {
      res.writeHead(403).end();
      return;
    }

    let body;
    try {
      body = await readFile(filePath);
    } catch {
      // SPA fallback: unknown paths serve the app shell.
      if (
        pathname.startsWith('/_expo/') ||
        pathname.startsWith('/assets/') ||
        pathname.startsWith('/icons/')
      ) {
        res.writeHead(404).end('Not found');
        return;
      }
      filePath = join(dist, 'index.html');
      body = await readFile(filePath);
    }

    const isAsset = pathname.startsWith('/_expo/static/') || pathname.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': TYPES[extname(filePath)] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(extname(filePath) === '.js' && pathname.endsWith('sw.js')
        ? { 'Service-Worker-Allowed': '/' }
        : {}),
    });
    res.end(body);
  } catch (error) {
    res.writeHead(500).end(String(error));
  }
});

server.listen(port, () => {
  console.log(`Serving Zviripo PWA at http://localhost:${port}`);
});
