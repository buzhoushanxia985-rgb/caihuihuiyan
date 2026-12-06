import puppeteer from 'puppeteer-core';
import path from 'node:path';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
const logs = [];
page.on('console', m => { if (m.type() === 'error') logs.push('[console.error] ' + m.text()); });
page.on('pageerror', e => logs.push('[pageerror] ' + e.message));

await page.goto('http://localhost:8788/index.html', { waitUntil: 'networkidle2' });

// 1) 内置样例
await page.click('#sample');
await page.waitForFunction(() => document.querySelectorAll('#tbody tr.data').length > 0, { timeout: 90000 });
await new Promise(r => setTimeout(r, 1500));
const detail = await page.$('#detail');
await detail.screenshot({ path: 'shot_detail.png' });

// 2) 真实上传另一份年报，验证上传路径
const input = await page.$('#file');
await input.uploadFile(path.resolve('samples/宏工科技2024年报.pdf'));
await page.waitForFunction(() => document.querySelector('#m-company')?.textContent.includes('宏工'), { timeout: 90000 });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: 'shot_upload.png', fullPage: false });

const rows = await page.$$eval('#tbody tr.data', trs => trs.map(tr => tr.innerText.replace(/\n/g, ' | ')));
console.log('上传宏工后的行:');
rows.forEach(r => console.log('  ' + r));
console.log('META:', await page.$eval('#meta', el => el.innerText.replace(/\n/g, ' / ')));
console.log('errors:', logs.length ? logs.join('\n') : 'none');
await browser.close();