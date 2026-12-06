/**
 * 生成"演示证据包"：把 3 份公开年报的 12 条记录逐条摊开，
 * 每条附来源 URL、页码、原文行快照、本期/上期、复算值与披露值、判定状态。
 * 目的：让评审能逐条回原文核对，而不是只看到一句"全部一致"。
 */
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { extractAnnualReport, groupLines } from './extract.js';

const SOURCES = [
  { file: 'samples/云中马2024年报.pdf', name: '云中马', board: '沪市主板', url: 'https://static.cninfo.com.cn/finalpage/2025-05-01/1223444180.PDF' },
  { file: 'samples/宏工科技2024年报.pdf', name: '宏工科技', board: '深市创业板', url: 'https://static.cninfo.com.cn/finalpage/2025-05-01/1223447070.PDF' },
  { file: 'samples/泛亚微透2024年报.pdf', name: '泛亚微透', board: '科创板', url: 'https://static.cninfo.com.cn/finalpage/2025-04-30/1223452204.pdf' },
];

const STATUS_TEXT = { ok: '复算一致', 'calc-only': '仅复算', manual: '需人工核对' };
const rows = [];

for (const s of SOURCES) {
  const data = new Uint8Array(fs.readFileSync(s.file));
  const doc = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
  let code = '';
  for (let p = 1; p <= Math.min(doc.numPages, 14) && !code; p++) {
    const t = groupLines((await (await doc.getPage(p)).getTextContent()).items).join(' ');
    code = (t.match(/股票代码\s*[：:]?\s*(\d{6})/) || [])[1]
        || (t.match(/A股[^0-9]{0,24}?(\d{6})/) || [])[1]
        || '';
  }
  const r = await extractAnnualReport(doc);
  for (const rec of r.records) {
    const head = rec.label.slice(0, 4);
    const snippet = rec.source.snippet && !rec.source.snippet.startsWith(head)
      ? `${rec.label} … ` + rec.source.snippet
      : rec.source.snippet;
    rows.push({
      公司: s.name, 股票代码: code, 板块: s.board, 报告期: r.period,
      科目: rec.label, 出处页: rec.source.page,
      本期: rec.cur === null ? '' : rec.cur.toFixed(2),
      上期: rec.prev === null ? '' : rec.prev.toFixed(2),
      程序复算同比: rec.calc === null ? '' : rec.calc.toFixed(2),
      披露同比: rec.disclosed === null ? '' : rec.disclosed.toFixed(2),
      金额单位: r.unit.label,
      判定: STATUS_TEXT[rec.status] || rec.status,
      说明: rec.note || '',
      原文行: snippet || '',
      来源URL: s.url,
      总页数: r.pages,
    });
  }
}

fs.mkdirSync('evidence', { recursive: true });

// CSV
const head = Object.keys(rows[0]);
const csv = [head, ...rows.map(r => head.map(k => r[k]))]
  .map(line => line.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
  .join('\r\n');
fs.writeFileSync('evidence/证据包.csv', '\uFEFF' + csv, 'utf8');

// Markdown
const byCompany = new Map();
for (const r of rows) {
  if (!byCompany.has(r.公司)) byCompany.set(r.公司, []);
  byCompany.get(r.公司).push(r);
}

let md = `# 演示证据包 · 财报慧眼（2026-12-06）

> 用途：支撑"3 份公开年报、12 条记录"的可行性验证，供评审逐条回原文核对。
> 说明：这不是准确率评测——没有 20 家标注样本，也没有统计整行完全正确率。样本只用于说明这条路走得通、边界在哪里。

## 一、样本来源（均为巨潮资讯网公开披露文件）

| 公司 | 代码 | 板块 | 报告期 | 总页数 | 原文 PDF |
|---|---|---|---|---|---|
`;
for (const s of SOURCES) {
  const rr = rows.find(x => x.公司 === s.name);
  md += `| ${s.name} | ${rr.股票代码} | ${s.board} | ${rr.报告期} | ${rr.总页数} | ${s.url} |\n`;
}

md += `\n## 二、12 条记录明细\n`;
for (const [company, list] of byCompany) {
  md += `\n### ${company}\n\n`;
  md += `| 科目 | 出处页 | 本期（元） | 上期（元） | 程序复算同比 | 披露同比 | 判定 | 说明 |\n|---|---|---|---|---|---|---|---|\n`;
  for (const r of list) {
    md += `| ${r.科目} | 第 ${r.出处页} 页 | ${r.本期 || '—'} | ${r.上期 || '—'} | ${r.程序复算同比 ? r.程序复算同比 + '%' : '—'} | ${r.披露同比 ? r.披露同比 + '%' : '—'} | ${r.判定} | ${r.说明 || ''} |\n`;
  }
}

md += `\n## 三、判定规则（提交前固定，不随结果调整）

1. **同比算法**：\`(本期 − 上期) ÷ |上期| × 100\`，上期为负时按绝对值做分母，并在说明里写明。
2. **一致性判定**：复算值与披露值都先对齐到两位小数，再判断是否相等；不做"经验容差"。相等记"复算一致"，不等记"需人工核对"。
3. **披露值来源**：只认两种——明确带百分号的数字，或表内确有"本期比上年增减"列时该列位上的数字（推断的会在说明里注明、界面标 *）。取不到就留空，记"仅复算"。
4. **不适用情形**：上期为 0、披露写"不适用"、金额单位认不出——一律不下"一致"结论，标"需人工核对"或"仅复算"。
5. **单位**：认"单位：元／千元／万元／亿元"（含"人民币万元"等写法）；认不出不做换算，全部改判人工核对。

## 四、原文行快照（程序切出的单元格原文，供比对）

`;
for (const r of rows) {
  md += `- **${r.公司} · ${r.科目}**（第 ${r.出处页} 页）：\`${r.原文行.replace(/`/g, '')}\`\n`;
}

md += `\n## 五、这份证据包不能证明什么

- 不能证明"年报抽取准确率"——样本只有 3 份，且都是结构较规整的年报；
- 不能证明通用性——季报、港股、境外报表格式、纯扫描件均未覆盖；
- 不能替代人工复核——判定是规则比对结果，不是审计结论。

文件同时提供 CSV 版（证据包.csv），可直接导入表格逐条勾核。
`;

fs.writeFileSync('evidence/证据包.md', md, 'utf8');
console.log('生成完成：evidence/证据包.md / 证据包.csv，共 ' + rows.length + ' 条');