import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless:'new'});
const p = await b.newPage();
await p.setViewport({width:390,height:844,isMobile:true});
await p.goto('https://buzhoushanxia985-rgb.github.io/caihuihuiyan/?demo=1', {waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,5000));
const wide = await p.evaluate(() => [...document.querySelectorAll('body *')]
  .map(el => ({tag:el.tagName, cls:(el.className||'').toString().slice(0,26), w:Math.round(el.getBoundingClientRect().width)}))
  .filter(x => x.w > 392).slice(0,12));
console.log(JSON.stringify(wide, null, 1));
await b.close();