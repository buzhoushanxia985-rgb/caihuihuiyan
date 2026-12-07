import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless:'new'});
const p = await b.newPage();
await p.setViewport({width:390,height:844,isMobile:true,deviceScaleFactor:2});
await p.goto('https://buzhoushanxia985-rgb.github.io/caihuihuiyan/?demo=1', {waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,6000));
const info = await p.evaluate(() => {
  const doc=document.documentElement;
  const tabs=document.querySelector('.tabs').getBoundingClientRect();
  return {scrollW:doc.scrollWidth, clientW:doc.clientWidth, tabsRight:Math.round(tabs.right), over: doc.scrollWidth>doc.clientWidth+2};
});
console.log('MOBILE:', JSON.stringify(info));
await p.screenshot({path:'shot_mobile.png'});
await b.close();