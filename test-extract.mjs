import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { extractAnnualReport } from './extract.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdfjs-dist/legacy/build/pdf.worker.mjs';

const dir = path.join(process.cwd(), 'samples');
for (const f of fs.readdirSync(dir).filter(x => x.toLowerCase().endsWith('.pdf'))) {
  const data = new Uint8Array(fs.readFileSync(path.join(dir, f)));
  const doc = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
  const r = await extractAnnualReport(doc);
  console.log('\n==== ' + f);
  console.log('公司:', r.company, '| 期间:', r.period, '| 单位:', r.unit.label, '| 页数:', r.pages);
  console.log(r.log.join(' / '));
  for (const x of r.records) {
    console.log(
      [x.label, '本期=' + (x.cur ?? '—'), '上期=' + (x.prev ?? '—'),
       '复算=' + (x.calc === null ? '—' : x.calc.toFixed(2) + '%'),
       '披露=' + (x.disclosed ?? '—'), x.status, x.delta ? '【变动≥30%】' : '', x.note].join(' | ')
    );
  }
}