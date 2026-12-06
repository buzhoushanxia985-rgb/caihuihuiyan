import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 1200, deviceScaleFactor: 2 });
await page.goto('https://buzhoushanxia985-rgb.github.io/caihuihuiyan/?demo=1', { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction(() => document.querySelectorAll('#tbody tr.data').length > 0, { timeout: 90000 });
await new Promise(r => setTimeout(r, 2500));
await page.screenshot({ path: 'shot_final.png', fullPage: true });
console.log('ok');
await browser.close();