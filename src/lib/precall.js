// The pre-call box an offer uses: the boxes you fill in on a lead, the sums worked out from them, and
// the questions to ask on the call. Shared by the browser (live results) and the server (PDF, email).
//
// config = { enabled, title, intro, items: [...], classic? }
//   { id, kind: 'input', label, unit: 'number' | 'money' | 'percent' | 'text', placeholder, default }
//   { id, kind: 'calc', label, formula, unit: 'money' | 'number' | 'percent', big }
//   { id, kind: 'question', label, share }
// A formula uses + - * / ( ), numbers and {id} of a box or an earlier sum. A percent box counts as a
// fraction in sums (30% is 0.3). classic: the original missed-calls setup, unchanged, which keeps its
// own PDF and email.

export const UNITS = [
  ['number', 'Number'],
  ['money', 'Dollars'],
  ['percent', 'Percent'],
  ['text', 'Text']
];

export const CLASSIC = {
  enabled: true,
  classic: true,
  title: 'Pre-call info',
  intro: 'What missed calls could be costing them. It goes in the PDF and the email you send before the call.',
  items: [
    { id: 'calls', kind: 'input', label: 'Missed calls a week', unit: 'number', placeholder: 'e.g. 10' },
    { id: 'value', kind: 'input', label: 'Average job', unit: 'money', placeholder: 'e.g. 850' },
    { id: 'rate', kind: 'input', label: 'Callers who become customers', unit: 'percent', default: 30 },
    { id: 'week', kind: 'calc', label: 'Lost each week', formula: '{calls} * {rate} * {value}', unit: 'money' },
    { id: 'month', kind: 'calc', label: 'Lost each month', formula: '{week} * 52 / 12', unit: 'money' },
    { id: 'year', kind: 'calc', label: 'Lost each year', formula: '{week} * 52', unit: 'money', big: true }
  ]
};
export const BLANK = { enabled: true, title: 'Pre-call info', intro: '', items: [] };
/** An offer with no setup yet: off, with the missed-calls setup ready if you switch it on. */
export const OFF = { ...CLASSIC, enabled: false };

const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 24) || 'item';

/** A clean setup: known kinds and units, unique ids, at most 40 items. Throws on a bad sum. */
export function cleanConfig(c) {
  if (!c || typeof c !== 'object') return { ...OFF };
  const used = new Set();
  const items = [];
  for (const x of (Array.isArray(c.items) ? c.items : []).slice(0, 40)) {
    const kind = ['input', 'calc', 'question'].includes(x?.kind) ? x.kind : 'input';
    const label = String(x?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!label) continue;
    let id = slug(x.id || label);
    while (used.has(id)) id = `${id}_2`;
    used.add(id);
    const it = { id, kind, label };
    if (kind === 'input') {
      it.unit = UNITS.some(([u]) => u === x.unit) ? x.unit : 'number';
      if (x.placeholder) it.placeholder = String(x.placeholder).slice(0, 60);
      if (x.default !== undefined && x.default !== '' && it.unit !== 'text' && Number.isFinite(Number(x.default))) it.default = Number(x.default);
    } else if (kind === 'calc') {
      it.unit = ['money', 'number', 'percent'].includes(x.unit) ? x.unit : 'number';
      it.formula = String(x.formula ?? '').slice(0, 300);
      const bad = checkFormula(it.formula, items);
      if (bad) throw new Error(`"${label}": ${bad}`);
      if (x.big) it.big = true;
    } else if (x.share) it.share = true;
    items.push(it);
  }
  const out = { enabled: c.enabled !== false, title: String(c.title ?? 'Pre-call info').trim().slice(0, 60) || 'Pre-call info', intro: String(c.intro ?? '').trim().slice(0, 300), items };
  if (c.classic && sameAsClassic(out)) out.classic = true;
  return out;
}
let classicItems;
const sameAsClassic = (c) => {
  classicItems ??= JSON.stringify(cleanConfig({ ...CLASSIC, classic: false }).items);
  return JSON.stringify(c.items) === classicItems && c.title === CLASSIC.title;
};

// ---------- sums ----------
function tokens(s) {
  const out = [];
  const re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|\{([a-z0-9_]+)\}|([-+*/()]))/gy;
  let m;
  let at = 0;
  while (at < s.length) {
    re.lastIndex = at;
    m = re.exec(s);
    if (!m) {
      if (/^\s*$/.test(s.slice(at))) break;
      throw new Error(`can't read "${s.slice(at).trim().slice(0, 12)}"`);
    }
    out.push(m[1] != null ? { n: Number(m[1]) } : m[2] != null ? { v: m[2] } : { op: m[3] });
    at = re.lastIndex;
  }
  return out;
}
// expr := term (('+'|'-') term)* ; term := factor (('*'|'/') factor)* ; factor := '-' factor | num | var | '(' expr ')'
function parse(s) {
  const t = tokens(s);
  let i = 0;
  const peek = () => t[i];
  function factor() {
    const x = t[i++];
    if (!x) throw new Error('ends too early');
    if (x.op === '-') return { neg: factor() };
    if (x.op === '(') {
      const e = expr();
      if (t[i++]?.op !== ')') throw new Error('a bracket is not closed');
      return e;
    }
    if (x.n != null) return { n: x.n };
    if (x.v) return { v: x.v };
    throw new Error(`"${x.op}" is in the wrong place`);
  }
  function term() {
    let a = factor();
    while (peek()?.op === '*' || peek()?.op === '/') a = { op: t[i++].op, a, b: factor() };
    return a;
  }
  function expr() {
    let a = term();
    while (peek()?.op === '+' || peek()?.op === '-') a = { op: t[i++].op, a, b: term() };
    return a;
  }
  if (!t.length) throw new Error('the sum is empty');
  const e = expr();
  if (i < t.length) throw new Error(`"${t[i].op ?? t[i].v ?? t[i].n}" is in the wrong place`);
  return e;
}
const varsOf = (e, out = []) => (e.v ? (out.push(e.v), out) : e.neg ? varsOf(e.neg, out) : e.op ? (varsOf(e.a, out), varsOf(e.b, out)) : out);
function run(e, vals) {
  if (e.n != null) return e.n;
  if (e.v) return vals[e.v];
  if (e.neg) {
    const x = run(e.neg, vals);
    return x == null ? null : -x;
  }
  const a = run(e.a, vals), b = run(e.b, vals);
  if (a == null || b == null) return null;
  if (e.op === '/') return b === 0 ? null : a / b;
  return e.op === '+' ? a + b : e.op === '-' ? a - b : a * b;
}

/** Why a sum can't be used (only boxes and earlier sums), or null when it's fine. */
export function checkFormula(formula, before) {
  try {
    const known = new Set(before.filter((x) => (x.kind === 'input' && x.unit !== 'text') || x.kind === 'calc').map((x) => x.id));
    const missing = varsOf(parse(formula)).find((v) => !known.has(v));
    return missing ? `{${missing}} isn't a number box or an earlier sum` : null;
  } catch (e) {
    return e.message;
  }
}

const toNum = (v) => {
  const x = parseFloat(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(x) ? x : null;
};

/**
 * Work it out for one lead. values: { [id]: what was typed }. Returns every item with its value,
 * and ready (every sum has an answer, or there are no sums and something is filled in).
 */
export function evaluate(config, values = {}) {
  const vals = {};
  const items = [];
  for (const it of config.items || []) {
    if (it.kind === 'input') {
      const raw = values[it.id] ?? it.default ?? '';
      if (it.unit === 'text') items.push({ ...it, value: String(raw ?? '') });
      else {
        const n = toNum(raw);
        vals[it.id] = n == null ? null : it.unit === 'percent' ? n / 100 : n;
        items.push({ ...it, value: n });
      }
    } else if (it.kind === 'calc') {
      let v = null;
      try {
        v = run(parse(it.formula), vals);
      } catch {}
      if (v != null && !Number.isFinite(v)) v = null;
      vals[it.id] = v;
      items.push({ ...it, value: v });
    } else items.push({ ...it, value: String(values[it.id] ?? '') });
  }
  const calcs = items.filter((x) => x.kind === 'calc');
  const filled = items.some((x) => x.kind !== 'calc' && x.value !== '' && x.value != null);
  return { items, calcs, big: calcs.find((x) => x.big) || calcs.at(-1) || null, ready: calcs.length ? calcs.every((x) => x.value != null) : filled };
}

/** A value shown the way its unit reads: $1,234, 30%, 12.5 or the text. */
export function show(it, v = it.value) {
  if (v == null || v === '') return '–';
  if (it.unit === 'text' || it.kind === 'question') return String(v);
  if (it.unit === 'money') return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-AU', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
  if (it.unit === 'percent') return `${+(it.kind === 'calc' ? v * 100 : v).toFixed(1)}%`;
  return (+v.toFixed(2)).toLocaleString('en-AU');
}
