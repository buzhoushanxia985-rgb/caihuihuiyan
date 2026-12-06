/**
 * 财报慧眼 · 年报关键科目提取与复算引擎
 *
 * 设计口径（与《产品说明计划书》一致，不越界）：
 *  1) 只做"提取 → 确定性复算 → 出处定位"，不做解读、不给投资结论；
 *  2) 同比一律由程序按固定口径重算，并把重算值与报告披露值对照，不一致就提示人工核对；
 *  3) 识别不足不猜数，直接标记"需人工核对"。
 */

export const SUBJECTS = [
  { key: 'revenue',   label: '营业收入' },
  { key: 'np_parent', label: '归属于上市公司股东的净利润' },
  { key: 'np_deduct', label: '扣非归母净利润' },
  { key: 'ocf',       label: '经营活动产生的现金流量净额' },
];

// 表体结束标志（遇到即停止解析，避免吃到"分季度""主要财务指标"等其他表）
const SECTION_END = ['主要财务指标', '分季度', '非经常性损益项目', '境内外会计准则', '审计意见'];

// 金额：允许千分位，固定两位小数（年报表内金额写法）
const AMOUNT_RE = /-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}/g;

/** 把 pdf.js 的 text items 按坐标聚成行，保留 y 坐标用于回原报告高亮 */
export function groupRows(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const y = Math.round(it.transform[5]);
    const x = it.transform[4];
    let row = rows.find(r => Math.abs(r.y - y) <= 3.2);
    if (!row) { row = { y, cells: [] }; rows.push(row); }
    row.cells.push({ x, s: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map(r => ({
      y: r.y,
      text: r.cells.sort((a, b) => a.x - b.x).map(c => c.s).join('').replace(/[ \u00a0]+/g, ' ').trim(),
    }))
    .filter(r => r.text);
}

export function groupLines(items) {
  return groupRows(items).map(r => r.text);
}

/** 行内首个数字之前的部分 = 标签文字；同时返回该行的数值记号 */
function splitLine(line) {
  AMOUNT_RE.lastIndex = 0;
  const m = AMOUNT_RE.exec(line);
  if (!m) return { label: line.replace(/\s/g, ''), nums: [] };
  const label = line.slice(0, m.index).replace(/\s/g, '');
  const nums = [];
  AMOUNT_RE.lastIndex = 0;
  let t;
  while ((t = AMOUNT_RE.exec(line)) !== null) {
    nums.push({ raw: t[0], value: Number(t[0].replace(/,/g, '')), pct: line[t.index + t[0].length] === '%' });
  }
  return { label, nums };
}

/** 依据标签文字判定属于哪个科目；无法判定返回 null */
function classify(label) {
  const s = label.replace(/[（(]元[）)]/g, '');
  // 排除同类但不同口径的行（净资产、总资产等），避免误认成净利润
  if (/净资产|总资产|负债|所有者权益/.test(s)) return null;
  if (/扣除[^。]{0,8}非经常性损益|非经常性损益[^。]{0,8}扣除/.test(s) && /归属|净利润/.test(s)) return 'np_deduct';
  if (/经营活动产生的现金流量净额/.test(s)) return 'ocf';
  if (/营业收入|营业总收入/.test(s)) return 'revenue';
  if (/归属于(上市公司|母公司)(股东|所有者)(的)?净利润/.test(s) || /^归属于(上市公司|母公司)(股东|所有者)$/.test(s)) return 'np_parent';
  return null;
}

/**
 * 解析"主要会计数据"表：逐行状态机
 * 标签可能被换行切断（如"归属于上市公司股东" / 数字行 / "的净利润（元）"），
 * 所以用累加器把标签片段拼起来，直到某行出现数字才落一条记录。
 */
function parseSection(lines, pageOfLine, yOfLine) {
  const found = new Map();
  let carry = '';
  let started = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!started) {
      if (line.includes('主要会计数据')) started = true;
      i++; continue;
    }
    if (SECTION_END.some(k => line.includes(k))) break;

    const { label, nums } = splitLine(line);
    if (!nums.length) {
      carry = (carry + label).slice(-60);
      i++; continue;
    }

    // 标签常被换行切断（"经营活动产生的现金" / 数字 / "流量净额"），
    // 若当前标签判不出科目，就用后面不含数字的行补全，补全成功才消费那些行。
    let fullLabel = (carry + label).slice(-60);
    let key = classify(fullLabel);
    let consume = 0;
    if (!key) {
      let cand = fullLabel;
      for (let j = i + 1; j < lines.length && j <= i + 2; j++) {
        const nx = splitLine(lines[j]);
        if (nx.nums.length || SECTION_END.some(k => lines[j].includes(k))) break;
        cand += nx.label;
        const k2 = classify(cand);
        if (k2) { key = k2; fullLabel = cand; consume = j - i; break; }
      }
    }
    carry = '';

    if (key && !found.has(key)) {
      const amounts = nums.filter(n => !n.pct);
      const pcts = nums.filter(n => n.pct);
      const cur = amounts.length ? amounts[0].value : null;
      const prev = amounts.length > 1 ? amounts[1].value : null;
      const disclosed = pcts.length ? pcts[0].value
        : (amounts.length > 2 && Math.abs(amounts[2].value) < 5000 ? amounts[2].value : null);

      let calc = null;
      if (cur !== null && prev !== null && prev !== 0) calc = ((cur - prev) / Math.abs(prev)) * 100;

      const prevNegative = prev !== null && prev < 0;
      let status = 'ok', note = '';
      if (cur === null || prev === null) { status = 'manual'; note = '本期或上期数值未识别，需人工核对'; }
      else if (disclosed === null) { status = 'calc-only'; note = '报告未给出可比增减幅，仅提供复算值'; }
      else if (Math.abs(calc - disclosed) > 0.06) { status = 'manual'; note = `复算值与披露值相差 ${(calc - disclosed).toFixed(2)} 个百分点，需人工核对`; }
      if (prevNegative) note = (note ? note + '；' : '') + '上期为负值，同比按绝对值口径复算';

      found.set(key, {
        key,
        label: SUBJECTS.find(s => s.key === key).label,
        cur, prev, calc, disclosed,
        yoyFlag: calc !== null && Math.abs(calc) >= 30,
        prevNegative,
        status, note,
        source: { page: pageOfLine[i], y: yOfLine ? yOfLine[i] : null, snippet: line.replace(/\s+/g, ' ').slice(0, 200) },
      });
    }
    i += 1 + consume;
  }
  return found;
}

function pageText(lines) { return lines.join(''); }

function detectCompany(firstLines) {
  const text = firstLines.join('');
  const m = text.match(/[\u4e00-\u9fa5]{2,18}(?:股份)?有限公司/);
  const y = text.match(/(20\d{2})\s*年\s*年度报告/);
  return { company: m ? m[0] : '', period: y ? `${y[1]} 年年度报告` : '' };
}

function detectUnit(pagesText) {
  if (/单位\s*[：:]\s*万元/.test(pagesText)) return { factor: 10000, label: '万元' };
  if (/单位\s*[：:]\s*千元/.test(pagesText)) return { factor: 1000, label: '千元' };
  return { factor: 1, label: '元' };
}

/**
 * 主入口：传入 pdf.js 的 PDFDocumentProxy
 * → { company, period, unit, pages, records, log }
 */
export async function extractAnnualReport(doc, { maxScan = 40, span = 2 } = {}) {
  const log = [];
  const firstLines = groupLines((await (await doc.getPage(1)).getTextContent()).items);
  const { company, period } = detectCompany(firstLines);

  let hitPage = 0;
  const limit = Math.min(doc.numPages, maxScan);
  for (let p = 1; p <= limit; p++) {
    const lines = groupLines((await (await doc.getPage(p)).getTextContent()).items);
    if (lines.some(l => l.includes('主要会计数据'))) { hitPage = p; break; }
  }
  if (!hitPage) {
    log.push(`前 ${limit} 页没有定位到"主要会计数据"表（可能是扫描件或版式非常规），需人工核对`);
    return { company, period, unit: { factor: 1, label: '元' }, pages: doc.numPages, records: [], log };
  }
  log.push(`第 ${hitPage} 页定位到"主要会计数据"表`);

  // 表可能跨页：命中页往后最多 span 页拼成一个区段，逐行记住来自哪一页
  const lines = [], pageOfLine = [], yOfLine = [];
  for (let p = hitPage; p <= Math.min(doc.numPages, hitPage + span); p++) {
    const ls = groupRows((await (await doc.getPage(p)).getTextContent()).items);
    for (const l of ls) { lines.push(l.text); pageOfLine.push(p); yOfLine.push(l.y); }
  }

  const unit = detectUnit(lines.slice(0, 120).join(''));
  log.push(`金额单位：${unit.label}`);

  const found = parseSection(lines, pageOfLine, yOfLine);
  const records = SUBJECTS.map(s => found.get(s.key) || {
    key: s.key, label: s.label, cur: null, prev: null, calc: null, disclosed: null,
    yoyFlag: false, status: 'manual', note: '未在该表定位到该科目', source: { page: hitPage, snippet: '' },
  });

  if (unit.factor !== 1) {
    for (const r of records) {
      if (r.cur !== null) r.cur *= unit.factor;
      if (r.prev !== null) r.prev *= unit.factor;
    }
  }

  const okCount = records.filter(r => r.status === 'ok').length;
  const calcCount = records.filter(r => r.status === 'calc-only').length;
  const manualCount = records.filter(r => r.status === 'manual').length;
  log.push(`4 个科目：${okCount} 条复算值与报告披露一致，${calcCount} 条仅给复算值，${manualCount} 条标记需人工核对`);
  return { company, period, unit, pages: doc.numPages, records, log };
}