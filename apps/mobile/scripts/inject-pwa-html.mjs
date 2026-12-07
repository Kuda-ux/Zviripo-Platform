#!/usr/bin/env node
/**
 * Post-export step for the Zviripo PWA.
 *
 * `expo export --platform web` emits a single index.html with a minimal head.
 * This script injects the PWA metadata (manifest, theme color, icons, app
 * meta) so the exported app is installable. It is idempotent — running it
 * twice does not duplicate tags.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = join(appRoot, 'dist', 'index.html');

const HEAD_TAGS = `    <title>Zviripo — Zimbabwe’s everyday marketplace</title>
    <meta name="description" content="Find products, shops, services and opportunities near you — or sell from your own shop, online or off." />
    <meta name="theme-color" content="#0a3527" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Zviripo" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
    <link rel="apple-touch-icon" href="/icons/icon-192.png" />`;

const html = readFileSync(indexPath, 'utf8');

if (html.includes('rel="manifest"')) {
  console.log('PWA head tags already present — skipping.');
  process.exit(0);
}

if (!html.includes('</head>')) {
  console.error('dist/index.html has no </head> — unexpected export output.');
  process.exit(1);
}

writeFileSync(indexPath, html.replace('</head>', `${HEAD_TAGS}\n  </head>`));
console.log('Injected PWA head tags into dist/index.html');
