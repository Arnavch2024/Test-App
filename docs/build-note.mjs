// Prints design-note.html to PDF and fails if it is not exactly one page.
import { chromium } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const path = (name) => fileURLToPath(new URL(name, import.meta.url));
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
const page = await browser.newPage();
await page.goto(pathToFileURL(path('design-note.html')).href);
const pdf = await page.pdf({ path: path('design-note.pdf'), preferCSSPageSize: true });
await browser.close();
const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
console.log(`design-note.pdf: ${pages} page(s)`);
if (pages !== 1) process.exit(1);
