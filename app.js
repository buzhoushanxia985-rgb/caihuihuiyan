import * as pdfjsLib from './vendor/pdf.min.mjs';
import { extractAnnualReport } from './extract.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const $ = id => document.getElementById(id);
const drop = $('drop'), fileInput = $('file'), tbody = $('tbody'), logEl = $('log');
const detail = $('detail'), canvas = $('canvas'), banner = $('banner');
const mUnit = $('m-unit');

let doc = null;          // 当前 PDFDocumentProxy
let result = null;       // 提取结果
let selected = null;     // 当前选中的科目 key
let rendering = false;

/* ---------- 工具 ---------- */
const fmtYuan = v => v === null || v === undefined
  ? '—'
  : v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = v => v === null || v === undefined
  ? '—'
  : (v > 0 ? '+' : '') + v.toFixed(2) + '%';

const STATUS = {
  ok:         { cls: 'ok',   text: '复算一致' },
  'calc-only':{ cls: 'warn', text: '仅复算' },
  manual:     { cls: 'bad',  text: '需人工核对' },
};

function setLog(lines) {
  logEl.innerHTML = '';
  for (const t of lines) {
    const li = document.createElement('li');
    li.textContent = t;
    logEl.appendChild(li);
  }
}

/* ---------- 主流程 ---------- */
async function handlePdf(buf, name) {
  $('fname').textContent = '文件：' + name;
  tbody.innerHTML = '<tr class="empty"><td colspan="7">解析中，请稍候……</td></tr>';
  detail.hidden = true; banner.hidden = true;
  $('export').disabled = true;

  try {
    doc = await pdfjsLib.getDocument({ data: buf }).promise;
    const t0 = performance.now();
    result = await extractAnnualReport(doc);
    const cost = ((performance.now() - t0) / 1000).toFixed(1);

    $('meta').hidden = false;
    $('m-company').textContent = result.company || '未识别';
    $('m-period').textContent = result.period || '未识别';
    $('m-unit').textContent = result.unit.label;
    $('m-pages').textContent = result.pages + ' 页';
    const pass = result.records.filter(r => r.status === 'ok').length;
    const total = result.records.length || 4;
    $('m-pass').textContent = `${pass} / ${total}`;

    setLog([...result.log, `解析耗时约 ${cost} 秒（本机浏览器内完成）`]);
    render(result);
    $('export').disabled = !result.records.length;
  } catch (e) {
    console.error(e);
    tbody.innerHTML = `<tr class="empty"><td colspan="7">解析失败：${e.message || e}。请确认文件是 PDF 年报，或换一份再试。</td></tr>`;
    setLog(['解析失败，未产生任何数值']);
  }
}

function render(r) {
  tbody.innerHTML = '';
  if (!r.records.length) {
    tbody.innerHTML = '<tr class="empty"><td colspan="7">没有定位到"主要会计数据"表，可能是扫描件或版式非常规，需要人工核对。</td></tr>';
    showBanner('这份文件在前 40 页里没有找到"主要会计数据"表。原型的处理方式是标记为需人工核对，不猜数字。');
    return;
  }
  if (r.records.every(x => x.status === 'manual')) {
    showBanner('全部科目都没能可靠提取。本原型宁可标"需人工核对"，也不给猜测值。');
  }

  for (const rec of r.records) {
    const st = STATUS[rec.status] || STATUS.manual;
    const tr = document.createElement('tr');
    tr.className = 'data';
    tr.dataset.key = rec.key;
    tr.innerHTML = `
      <td class="subject">${rec.label}${rec.yoyFlag ? '<span class="flag">变动≥30%</span>' : ''}</td>
      <td class="num">${fmtYuan(rec.cur)}</td>
      <td class="num">${fmtYuan(rec.prev)}</td>
      <td class="num"><b>${fmtPct(rec.calc)}</b></td>
      <td class="num">${rec.disclosed === null ? '—' : rec.disclosed.toFixed(2) + '%' + (rec.disclosedInferred ? '<span class="inf" title="按列位推断，需对照原文确认">*</span>' : '')}</td>
      <td><span class="badge ${st.cls}">${st.text}</span></td>
      <td>第 ${rec.source.page} 页</td>`;
    tr.addEventListener('click', () => selectRecord(rec, tr));
    tbody.appendChild(tr);
  }
  const first = r.records.find(x => x.cur !== null) || r.records[0];
  const row = tbody.querySelector(`tr[data-key="${first.key}"]`);
  if (row) selectRecord(first, row);
}

function showBanner(msg) {
  banner.textContent = msg;
  banner.hidden = false;
}

/* ---------- 回原文核对 ---------- */
async function selectRecord(rec, tr) {
  selected = rec.key;
  tbody.querySelectorAll('tr.data').forEach(x => x.classList.toggle('sel', x === tr));
  detail.hidden = false;
  $('d-page').textContent = '第 ' + rec.source.page + ' 页';
  $('d-snippet').textContent = rec.source.snippet || '（该科目未在表中定位到原文行）';
  $('d-note').textContent = rec.note
    ? '说明：' + rec.note
    : '已定位到疑似来源行，请对照原文复核。';
  await renderPage(rec.source.page, rec.source.y);
}

async function renderPage(pageNo, y) {
  if (!doc || rendering) return;
  rendering = true;
  try {
    const page = await doc.getPage(pageNo);
    const base = page.getViewport({ scale: 1 });
    const targetW = canvas.parentElement.clientWidth - 2 || 720;
    const scale = Math.min(1.6, Math.max(0.9, targetW / base.width));
    const vp = page.getViewport({ scale });
    canvas.width = vp.width;
    canvas.height = vp.height;
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: vp }).promise;

    if (y !== null && y !== undefined) {
      const [vx, vy] = vp.convertToViewportPoint(0, y);
      const h = 9 * scale;
      ctx.save();
      ctx.fillStyle = 'rgba(180,120,45,0.22)';
      ctx.fillRect(0, vy - h, vp.width, h * 2);
      ctx.strokeStyle = 'rgba(180,120,45,0.75)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, vy - h, vp.width - 1, h * 2);
      ctx.restore();

      // 让高亮行落在可视区域中间，避免评审还要自己滚
      const wrapEl = canvas.parentElement;
      wrapEl.scrollTop = Math.max(0, vy - wrapEl.clientHeight / 2);
    }
  } catch (e) {
    console.error(e);
  } finally {
    rendering = false;
  }
}

/* ---------- 导出核对记录 ---------- */
function exportCsv() {
  if (!result) return;
  const head = ['公司', '报告期', '科目', '本期(元)', '上期(元)', '程序复算同比(%)', '报告披露同比(%)', '核对状态', '说明', '出处页码'];
  const rows = result.records.map(r => [
    result.company, result.period, r.label,
    r.cur ?? '', r.prev ?? '',
    r.calc === null ? '' : r.calc.toFixed(2),
    r.disclosed === null ? '' : r.disclosed.toFixed(2),
    (STATUS[r.status] || STATUS.manual).text, r.note, r.source.page,
  ]);
  const csv = [head, ...rows]
    .map(line => line.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `核对记录_${(result.company || '年报').slice(0, 12)}_${(result.period || '').replace(/\s/g, '')}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ---------- 事件绑定 ---------- */
$('pick').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async e => {
  const f = e.target.files[0];
  if (f) handlePdf(new Uint8Array(await f.arrayBuffer()), f.name);
});

$('sample').addEventListener('click', async () => {
  $('sample').disabled = true;
  $('sample').textContent = '载入样例…';
  try {
    const res = await fetch('./samples/sample-2024.pdf');
    if (!res.ok) throw new Error('样例文件未找到');
    handlePdf(new Uint8Array(await res.arrayBuffer()), '内置样例：某 A 股 2024 年年度报告');
  } catch (e) {
    tbody.innerHTML = `<tr class="empty"><td colspan="7">样例载入失败：${e.message}</td></tr>`;
  } finally {
    $('sample').disabled = false;
    $('sample').textContent = '用内置样例';
  }
});

$('export').addEventListener('click', exportCsv);

['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => {
  e.preventDefault(); drop.classList.add('over');
}));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => {
  e.preventDefault(); drop.classList.remove('over');
}));
drop.addEventListener('drop', async e => {
  const f = e.dataTransfer.files[0];
  if (f && /\.pdf$/i.test(f.name)) handlePdf(new Uint8Array(await f.arrayBuffer()), f.name);
  else if (f) $('fname').textContent = '请拖入 PDF 文件';
});

window.addEventListener('resize', () => {
  if (!result || !selected) return;
  const rec = result.records.find(r => r.key === selected);
  if (rec) renderPage(rec.source.page, rec.source.y);
});

// 演示用：地址后加 ?demo=1 自动加载内置样例，方便评审一键看效果
if (/[?&]demo=1/.test(location.search)) {
  window.addEventListener('load', () => setTimeout(() => $('sample').click(), 120));
}