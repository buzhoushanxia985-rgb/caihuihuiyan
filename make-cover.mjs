import puppeteer from 'puppeteer-core';

const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--font-render-hinting=none'] });
const page = await browser.newPage();

async function shot(file, w, h, out) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.goto('file:///' + file.replace(/\\/g, '/'), { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: out });
  console.log('saved', out);
}

await shot('C:\\Users\\Administrator\\Doubao\\chats\\2026-12-06\\new-chat\\s3_demo\\cover.html', 1600, 900, 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-06\\new-chat\\s3_demo\\cover-16x9.png');
await shot('C:\\Users\\Administrator\\Doubao\\chats\\2026-12-06\\new-chat\\s3_demo\\icon.html', 512, 512, 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-06\\new-chat\\s3_demo\\icon-512.png');
await browser.close();