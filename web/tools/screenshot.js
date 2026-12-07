#!/usr/bin/env node
// Render the web dashboard headlessly with mock data and save screenshots.
//
//   node web/tools/screenshot.js [out-dir] [--size 1280x800] [--only overview-normal]
//
// Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
// Fails (exit 1) on any page error, so it doubles as a smoke test.
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const [w, h] = opt('--size', '1280x800').split('x').map(Number);
const only = opt('--only', null);
const out = path.resolve(args[0] || 'web-screenshots');
fs.mkdirSync(out, { recursive: true });
const index = 'file://' + path.resolve(__dirname, '..', 'index.html');

// name → query string
const SHOTS = {
  'overview-normal': 'scenario=normal',
  'overview-alerts': 'scenario=alerts',
  'overview-evening': 'scenario=evening&clock=24h',
  'forecast-rain': 'scenario=rain&page=forecast',
  'forecast-snow': 'scenario=snow&page=forecast',
  'alerts-page': 'scenario=alerts&page=alerts',
  'settings': 'scenario=normal&settings',
  'hearth-autumn': 'scenario=normal&style=hearth&season=autumn',
  'almanac-spring': 'scenario=rain&style=almanac&season=spring&page=forecast',
  'window-winter': 'scenario=normal&style=window&season=winter',
  'window-summer-forecast': 'scenario=evening&style=window&season=summer&page=forecast',
  'effect-christmas': 'scenario=normal&style=hearth&season=winter&effect=christmas',
  'effect-rain': 'scenario=rain&effect=rain',
  'effect-snow': 'scenario=snow&style=window&season=winter&effect=snow',
  'effect-fireworks': 'scenario=night&effect=fireworks',
  'effect-leaves': 'scenario=normal&style=hearth&season=autumn&effect=wind',
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(`${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  for (const [name, qs] of Object.entries(SHOTS)) {
    if (only && name !== only) continue;
    await page.goto(`${index}?${qs}&effects=${qs.includes('effect=') ? 'on' : 'off'}`);
    await page.waitForSelector('html[data-ready="1"]', { timeout: 15000 });
    await page.waitForTimeout(qs.includes('effect=') ? 2500 : 600);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    console.log(`${name}.png`);
  }
  await browser.close();
  if (errors.length) {
    console.error('page errors:\n' + errors.join('\n'));
    process.exit(1);
  }
})();
