/**
 * insight.js —— 结论层：把"已经复算过的数字"翻译成人话
 *
 * 设计红线（与 extract.js 一致）：
 * 1. 只用已提取、已复算的结构化数值，不调用模型、不猜数字；
 * 2. 每条结论都要能被上面的数值直接验证，话说不到的地方就不说；
 * 3. 输出一律标注"规则结论，不构成投资建议/理财建议"。
 */

const pct = v => (v === null || v === undefined || Number.isNaN(v)) ? null : v;

/* ============ 企业版：从 4 个科目推出可验证的经营结论 ============ */

export function companyInsight(records) {
  const get = k => records.find(r => r.key === k) || null;
  const rev = get('revenue'), np = get('np_parent'), dnp = get('np_deduct'), cf = get('ocf');

  const metrics = [];
  const push = (label, value, tone, hint) => metrics.push({ label, value, tone, hint });

  const revG = rev && pct(rev.calc), npG = np && pct(np.calc);
  if (revG !== null) {
    push('营收同比', fmtG(revG), toneOf(revG, 0), '规模是在扩还是在缩');
  }
  if (npG !== null) {
    push('归母净利同比', fmtG(npG), toneOf(npG, 0), '最终落到股东口袋的钱');
  }
  if (revG !== null && npG !== null) {
    const gap = npG - revG;
    push('利润与营收增速差', (gap > 0 ? '+' : '') + gap.toFixed(2) + ' pp', gap < -3 ? 'bad' : gap > 3 ? 'good' : 'flat',
      gap < 0 ? '收入涨得比利润快，成本或费用吃掉了增量' : '利润跑在收入前面');
  }
  // 扣非占归母：衡量利润有多少靠"一次性"
  if (dnp && np && dnp.cur !== null && np.cur !== null && np.cur !== 0) {
    const ratio = dnp.cur / np.cur * 100;
    push('扣非占归母', ratio.toFixed(1) + '%', ratio >= 90 ? 'good' : ratio >= 70 ? 'flat' : 'warn',
      ratio < 90 ? '差额来自政府补助、处置资产等非经常性损益，明年不一定有' : '利润主要来自主营业务');
  }
  // 现金含量：经营现金流净额 / 归母净利
  if (cf && np && cf.cur !== null && np.cur !== null && np.cur > 0) {
    const cash = cf.cur / np.cur;
    push('利润现金含量', cash.toFixed(2) + ' 倍', cash >= 1 ? 'good' : cash >= 0.5 ? 'flat' : 'warn',
      '每 1 元账面利润，实际收回多少现金');
  }

  const sentences = [];
  let tone = 'flat';

  if (revG !== null && npG !== null) {
    if (revG > 0 && npG < 0) {
      sentences.push(`收入还在长（${fmtG(revG)}），利润却掉了（${fmtG(npG)}）——生意做得更大，钱没多赚，差额基本被成本或费用吃掉了。`);
      tone = 'warn';
    } else if (revG < 0 && npG < 0 && npG < revG) {
      sentences.push(`收入和利润一起降，利润降得比收入更狠（${fmtG(npG)} vs ${fmtG(revG)}），说明固定成本没跟着降。`);
      tone = 'warn';
    } else if (revG > 0 && npG > 0 && npG > revG) {
      sentences.push(`收入涨 ${fmtG(revG)}、利润涨 ${fmtG(npG)}，利润跑在收入前面，这一年是"越做越赚"。`);
      tone = 'good';
    } else if (revG < 0 && npG > 0) {
      sentences.push(`收入降了 ${fmtG(revG)}，利润反而涨 ${fmtG(npG)}——多半是砍了低毛利业务或压了费用，规模换利润。`);
      tone = 'flat';
    } else {
      sentences.push(`收入 ${fmtG(revG)}、利润 ${fmtG(npG)}，两个方向基本同步，经营上没有明显剪刀差。`);
    }
  }

  if (cf && cf.cur !== null && cf.prev !== null && cf.cur > 0 && cf.prev < 0) {
    sentences.push('经营现金流从负数转成正数：利润之外，账上的钱是真收回来了，这比利润表好看更实在。');
    if (tone !== 'warn') tone = 'good';
  } else if (cf && cf.cur !== null && cf.cur < 0) {
    sentences.push('经营现金流仍是负的：账面上赚的钱还没落进口袋，应收或存货占着资金。');
    tone = 'warn';
  }

  if (dnp && np && dnp.cur !== null && np.cur > 0 && dnp.cur / np.cur < 0.7) {
    sentences.push('扣非净利不到归母净利的七成，意味着相当一部分利润来自非经常性项目，明年未必重复。');
    if (tone === 'good') tone = 'flat';
  }

  return {
    mode: 'company',
    tone,
    oneLine: sentences[0] || '这四项数据不足以给出方向性判断，先看表格逐条核对。',
    more: sentences.slice(1),
    metrics,
    disclaimer: '以上为基于年报披露数值的规则结论，不构成投资建议，也不替代读原文。',
  };
}

function fmtG(v) { return (v > 0 ? '+' : '') + v.toFixed(2) + '%'; }
function toneOf(v, base) { return v > base + 3 ? 'good' : v < base - 3 ? 'bad' : 'flat'; }

/* ============ 个人版：把同一套规则用到自己的账单 ============ */

const FIXED_CATS = new Set(['房租', '订阅', '通讯', '保险', '房贷', '学费']);
const SOFT_CATS = new Set(['人情', '医疗', '学习']);

/** rows: [{date:'2026-11-03', amount:32.5, category:'餐饮', note:'午饭'}] */
export function analyzeLedger(rows) {
  const list = rows.filter(r => r && r.amount !== null && !Number.isNaN(r.amount));
  if (!list.length) return null;

  const byMonth = new Map();
  for (const r of list) {
    const m = (r.date || '').slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(r);
  }
  const months = [...byMonth.keys()].sort();
  const cur = months[months.length - 1];
  const prev = months[months.length - 2];
  const curRows = byMonth.get(cur) || [];
  const prevRows = prev ? byMonth.get(prev) : [];

  const sum = arr => arr.reduce((a, b) => a + b.amount, 0);
  const curTotal = sum(curRows), prevTotal = sum(prevRows);
  const mom = prevTotal > 0 ? (curTotal - prevTotal) / prevTotal * 100 : null;

  const catSum = new Map();
  for (const r of curRows) catSum.set(r.category, (catSum.get(r.category) || 0) + r.amount);
  const cats = [...catSum.entries()].map(([name, amount]) => ({
    name, amount, share: amount / curTotal * 100,
    count: curRows.filter(r => r.category === name).length,
    fixed: FIXED_CATS.has(name),
  })).sort((a, b) => b.amount - a.amount);

  const prevCat = new Map();
  for (const r of prevRows) prevCat.set(r.category, (prevCat.get(r.category) || 0) + r.amount);

  const fixedTotal = cats.filter(c => c.fixed).reduce((a, b) => a + b.amount, 0);
  const fixedShare = fixedTotal / curTotal * 100;

  // 订阅：同名同额的重复扣款
  const subRows = curRows.filter(r => r.category === '订阅' || /会员|订阅|月卡|包月/.test(r.note || ''));
  const subKeys = new Map();
  for (const r of subRows) {
    const k = `${r.note}|${r.amount}`;
    subKeys.set(k, (subKeys.get(k) || 0) + 1);
  }
  const subTotal = sum(subRows);

  // 餐饮外卖频次（只统计备注里写明"外卖"的，食堂不算）
  const takeoutRows = curRows.filter(r => r.category === '餐饮' && /外卖|美团|饿了么/.test(r.note || ''));
  const foodRows = curRows.filter(r => r.category === '餐饮');
  const foodTotal = sum(foodRows);
  const foodAvg = foodRows.length ? foodTotal / foodRows.length : 0;
  const takeoutAvg = takeoutRows.length ? sum(takeoutRows) / takeoutRows.length : 0;

  // 最大单笔（排除房租这类固定支出，房租不是"这个月多花的"）
  const biggest = [...curRows].filter(r => !FIXED_CATS.has(r.category)).sort((a, b) => b.amount - a.amount)[0];

  // 涨幅最大的类别
  let topRise = null;
  for (const c of cats) {
    const p = prevCat.get(c.name) || 0;
    const d = c.amount - p;
    if (d > 0 && (!topRise || d > topRise.delta)) topRise = { name: c.name, delta: d, amount: c.amount, prev: p };
  }

  const metrics = [
    { label: `${cur} 支出`, value: '¥' + money(curTotal), tone: 'flat', hint: '本月所有记账条目合计' },
    { label: '环比上月', value: mom === null ? '—' : fmtG(mom), tone: mom === null ? 'flat' : (mom > 5 ? 'warn' : mom < -5 ? 'good' : 'flat'), hint: prev ? `上月合计 ¥${money(prevTotal)}` : '只有一个月的数据' },
    { label: '固定支出占比', value: fixedShare.toFixed(0) + '%', tone: fixedShare > 55 ? 'warn' : 'flat', hint: '房租、订阅这类每月跑不掉的' },
    { label: '订阅合计', value: '¥' + money(subTotal), tone: subTotal > 100 ? 'warn' : 'flat', hint: `${subRows.length} 笔，${subKeys.size} 个不同项` },
  ];

  /* 规则建议：每条都写清依据 */
  const tips = [];

  if (mom !== null && mom > 5 && topRise) {
    const soft = SOFT_CATS.has(topRise.name);
    tips.push({
      title: `多出来的钱主要花在「${topRise.name}」`,
      detail: topRise.prev
        ? `比上月多 ¥${money(topRise.delta)}（上月 ¥${money(topRise.prev)} → 本月 ¥${money(topRise.amount)}）。`
        : `上月没有这一类支出，本月 ¥${money(topRise.amount)}。`,
      verdict: soft
        ? '这一类属于该花的钱——人情、看病、学东西，不必自责。'
        : '这一类可以调：先看是不是有几次是"顺手点的"，下个月把次数压一压就回来了。',
      tone: soft ? 'flat' : 'warn',
    });
  }

  if (subRows.length >= 2) {
    const detail = [...subKeys.entries()].map(([k, n]) => {
      const [note, amt] = k.split('|');
      return `${note} ¥${money(Number(amt))}${n > 1 ? `（${n} 次）` : ''}`;
    }).join('、');
    tips.push({
      title: `订阅 ${subRows.length} 笔、合计 ¥${money(subTotal)}`,
      detail: `本月明细：${detail}。`,
      verdict: subTotal > 100
        ? '超过一顿正经饭的钱了。把最近一个月没打开过的那个停掉，不用全砍。'
        : '金额不大，但建议每月对着清单勾一遍，别让"忘了取消"变成长期支出。',
      tone: subTotal > 100 ? 'warn' : 'flat',
    });
  }

  if (takeoutRows.length >= 6) {
    const save = Math.round(takeoutAvg * 2 * 4); // 每周少两次，一个月约 8 次
    tips.push({
      title: `外卖 ${takeoutRows.length} 笔，均单 ¥${money(takeoutAvg)}`,
      detail: `外卖合计 ¥${money(sum(takeoutRows))}，占餐饮支出的 ${(sum(takeoutRows) / foodTotal * 100).toFixed(0)}%；按这个均单，一周少吃 2 次，一个月大约省 ¥${money(save)}。`,
      verdict: '这是估算，不是命令——省下来的钱建议直接转进一个单独的账户，否则会花在别处。',
      tone: 'flat',
    });
  } else if (foodRows.length >= 8) {
    tips.push({
      title: `餐饮 ${foodRows.length} 笔，均单 ¥${money(foodAvg)}`,
      detail: `本月餐饮合计 ¥${money(foodTotal)}，其中外卖只有 ${takeoutRows.length} 笔——大部分是食堂，已经很省了。`,
      verdict: '这类支出压不出多少，别在这里为难自己。',
      tone: 'good',
    });
  }

  if (fixedShare > 55) {
    tips.push({
      title: `固定支出占了 ${fixedShare.toFixed(0)}%`,
      detail: `房租、订阅这类跑不掉的钱合计 ¥${money(fixedTotal)}，弹性支出只有 ¥${money(curTotal - fixedTotal)}。`,
      verdict: '这种情况下"少喝奶茶"意义不大，真正能动的是房租和订阅，别在几块钱上为难自己。',
      tone: 'warn',
    });
  }

  if (biggest && biggest.amount > curTotal * 0.15) {
    tips.push({
      title: '这个月有一笔大额支出',
      detail: `「${biggest.note || biggest.category}」¥${money(biggest.amount)}，占本月支出的 ${(biggest.amount / curTotal * 100).toFixed(0)}%。`,
      verdict: '单笔大额会让"我这个月是不是乱花"的感觉放大，先把这笔刨掉再看，剩下的其实很正常。',
      tone: 'flat',
    });
  }

  if (!tips.length) {
    tips.push({
      title: '这个月没有明显可优化的项',
      detail: `固定支出 ${fixedShare.toFixed(0)}%，订阅 ¥${money(subTotal)}，餐饮均单 ¥${money(foodAvg)}。`,
      verdict: '数据上没什么刺眼的地方，不用为了"省钱"硬找问题。',
      tone: 'good',
    });
  }

  const oneLine = mom === null
    ? `这个月一共花了 ¥${money(curTotal)}，先记满两个月，环比才有意义。`
    : mom > 5
      ? `这个月比上月多花 ¥${money(curTotal - prevTotal)}（${fmtG(mom)}），主要来自「${topRise ? topRise.name : cats[0].name}」。`
      : mom < -5
        ? `这个月比上月少花 ¥${money(prevTotal - curTotal)}（${fmtG(mom)}），控制住了。`
        : `这个月和上月基本持平（${fmtG(mom)}），支出结构没大变化。`;

  return {
    mode: 'personal',
    month: cur,
    total: curTotal,
    oneLine,
    metrics,
    tips,
    cats,
    count: curRows.length,
    disclaimer: '以上为按你自己账单跑出的规则结论，不是理财建议；金额均来自本地文件，未上传。',
  };
}

export function parseLedgerCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const split = l => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(s => s.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
  const head = split(lines[0]).map(h => h.trim());
  const idx = {
    date: head.findIndex(h => /日期|时间|date/i.test(h)),
    amount: head.findIndex(h => /金额|支出|amount/i.test(h)),
    category: head.findIndex(h => /类别|分类|category/i.test(h)),
    note: head.findIndex(h => /备注|说明|note|摘要/i.test(h)),
  };
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = split(line);
    const amount = Number(String(c[idx.amount] ?? '').replace(/[¥,\s]/g, ''));
    if (Number.isNaN(amount)) continue;
    rows.push({
      date: (c[idx.date] || '').trim(),
      amount,
      category: (c[idx.category] || '其他').trim() || '其他',
      note: (c[idx.note] || '').trim(),
    });
  }
  return rows;
}

function money(v) {
  return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}