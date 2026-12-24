// Renders the PNG icons from public/icon.svg.
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const svg = await readFile('public/icon.svg', 'utf8'), browser = await chromium.launch(), page = await browser.newPage();
for (const size of [180, 192, 512]) { await page.setViewportSize({ width: size, height: size }); await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`); await page.screenshot({ path: `public/icon-${size}.png` }); }
await browser.close();
