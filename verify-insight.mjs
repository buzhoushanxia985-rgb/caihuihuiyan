import puppeteer from 'puppeteer-core';
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const base = process.argv[2] || 'http://localhost:8788';

const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new' });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
page.on('pageerror', e => console.log('PAGE ERROR:', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });

// —— 企业版
await page.goto(base + '/?demo=1', { waitUntil: 'networkidle2' });
await page.waitForFunction(() => !document.querySelector('#insight').hidden, { timeout: 60000 });
const comp = await page.evaluate(() => ({
  line: document.querySelector('#i-line').textContent,
  more: [...document.querySelectorAll('#i-more li')].map(x => x.textContent),
  metrics: [...document.querySelectorAll('#i-metrics .metric')].map(x => x.innerText.replace(/\n/g, ' | ')),
  rows: [...document.querySelectorAll('#tbody tr.data')].map(tr => tr.innerText.replace(/\s+/g, ' ').slice(0, 80)),
}));
console.log('=== 企业版 ===');
console.log(comp.line);
comp.more.forEach(s => console.log('  -', s));
comp.metrics.forEach(s => console.log('  [m]', s));
comp.rows.forEach(s => console.log('  [r]', s));
await page.screenshot({ path: 'shot_company_insight.png', fullPage: false });

// —— 个人版
await page.goto(base + '/?demo=personal', { waitUntil: 'networkidle2' });
await page.waitForFunction(() => !document.querySelector('#pinsight').hidden, { timeout: 60000 });
const per = await page.evaluate(() => ({
  line: document.querySelector('#pi-line').textContent,
  metrics: [...document.querySelectorAll('#pi-metrics .metric')].map(x => x.innerText.replace(/\n/g, ' | ')),
  tips: [...document.querySelectorAll('#pi-tips .tip')].map(x => x.innerText.replace(/\n/g, ' / ')),
  cats: [...document.querySelectorAll('.cat')].map(x => x.innerText.replace(/\s+/g, ' ').slice(0, 60)),
}));
console.log('=== 个人版 ===');
console.log(per.line);
per.metrics.forEach(s => console.log('  [m]', s));
per.tips.forEach(s => console.log('  [t]', s));
per.cats.forEach(s => console.log('  [c]', s));
await page.screenshot({ path: 'shot_personal_insight.png', fullPage: false });

await browser.close();