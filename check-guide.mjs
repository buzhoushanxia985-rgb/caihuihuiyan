import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless:'new'});
const p = await b.newPage();
await p.setViewport({width:1440,height:900});
await p.goto('https://buzhoushanxia985-rgb.github.io/caihuihuiyan/', {waitUntil:'networkidle2'});
const g = await p.evaluate(() => { const el=document.querySelector('#guide'); return el ? el.innerText.replace(/\s+/g,' ').slice(0,120) : null; });
console.log('GUIDE:', g);
await p.screenshot({path:'shot_guide.png'});
await b.close();