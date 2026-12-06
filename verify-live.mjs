import puppeteer from 'puppeteer-core';

const url = process.argv[2] || 'https://buzhoushanxia985-rgb.github.io/caihuihuiyan/?demo=1';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
page.on('requestfailed', r => errs.push('[reqfail] ' + r.url()));

const t0 = Date.now();
await page.goto(url, { waitUntil: 'networkidle2', timeout: 90000 });
try {
  await page.waitForFunction(() => document.querySelectorAll('#tbody tr.data').length > 0, { timeout: 90000 });
  await new Promise(r => setTimeout(r, 2000));
  const rows = await page.$$eval('#tbody tr.data', trs => trs.map(t => t.innerText.replace(/\n/g, ' | ')));
  console.log('线上可用，耗时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  rows.forEach(r => console.log('  ' + r));
  console.log('META:', await page.$eval('#meta', el => el.innerText.replace(/\n/g, ' / ')));
  await page.screenshot({ path: 'shot_live.png', fullPage: false });
} catch (e) {
  console.log('线上未出结果: ' + e.message);
  await page.screenshot({ path: 'shot_live_fail.png' });
}
console.log('errors:', errs.length ? errs.slice(0, 6).join('\n') : 'none');
await browser.close();