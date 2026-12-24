// "Ask AI", the rules without any screen (tested by scripts/t-ask-ai-logic.mjs):
//  - which pages' words are sent with a question (only the ones needed, with a hard limit), and how that is said to the person,
//  - the second check of what the AI asked to change (the server checked it first: cloud/src/pdf-intent.js).
import type { AskAction, AskPage } from '../shared/ask-ai';

export const LIMITS = { pages: 20, chars: 30000, perPage: 6000 };
/** a page with fewer letters than this is a picture (a scan) or empty */
export const NO_TEXT = 10;

/** a change is only kept when the person's own sentence asks for that kind of change (same list as the server) */
export const ASKS: Record<AskAction['kind'], RegExp> = {
  rotate: /\b(rotat\w*|turn\w*|sideways|upside|flip\w*|straighten|landscape|portrait|girar?)\b/i,
  delete: /\b(delet\w*|remov\w*|erase|drop|discard|get rid|take out|throw (away|out)|cut|keep only|borr\w+|elimin\w+|quit\w+)\b/i,
  move: /\b(mov\w+|re-?order\w*|re-?arrang\w*|swap\w*|put|bring|order|mueve\w*|mover)\b/i,
  extract: /\b(extract\w*|separat\w*|split\w*|pull (out)?|copy|new (pdf|file|document)|own (pdf|file)|save only|only page\w*)\b/i,
  merge: /\b(merg\w*|combin\w*|join\w*|append\w*|add|attach|together|unir|juntar)\b/i,
  page_numbers: /\b(number\w*|paginat\w*|numera\w*)\b/i,
  watermark: /\b(watermark\w*|stamp\w*|across|marca de agua)\b/i,
  highlight: /\b(highlight\w*|mark\w*|resalt\w*)\b/i,
  fill: /\b(fill\w*|enter|type|put|write|tick|check|uncheck|select|choose|my name|answer|llena\w*)\b/i,
  sign: /\b(sign\w*|initial\w*|firma\w*)\b/i,
};

/** page numbers said in the question: "page 3", "pages 2-4 and 7", "the last page", "this page" */
export function pagesIn(q: string, count: number, current: number): number[] {
  const out = new Set<number>();
  const add = (n: number) => { if (n >= 1 && n <= count) out.add(n); };
  for (const m of q.matchAll(/\b(?:pages?|pg\.?)\s*((?:\d+(?:\s*(?:-|–|to|through)\s*\d+)?(?:\s*(?:,|and|&)\s*)?)+)/gi)) {
    for (const r of m[1].matchAll(/(\d+)(?:\s*(?:-|–|to|through)\s*(\d+))?/g)) {
      const a = Number(r[1]), b = r[2] ? Math.min(Number(r[2]), count) : a;
      for (let n = a; n <= b && out.size < 500; n++) add(n);
    }
  }
  if (/\bfirst page\b/i.test(q)) add(1);
  if (/\blast page\b/i.test(q)) add(count);
  if (/\b(this|current) page\b/i.test(q)) add(current);
  return [...out].sort((a, b) => a - b);
}

const PAGE_WORK = /^\s*((please|now|can you|could you)[\s,]+)*(rotate|turn|flip|delete|remove|move|put|swap|extract|separate|split|merge|combine|join|add|number)\b/i;
const NEEDS_WORDS = /\b(about|says?|saying|mention\w*|with|that|which|where|contain\w*|blank|empty|called|titled|regarding|word\w*|summar\w*|explain\w*|translat\w*)\b/i;
/** "rotate page 2", "add page numbers": nothing has to be read for these */
export const isPageWork = (q: string) => PAGE_WORK.test(q) && /\b(pages?|files?|pdfs?|watermark|numbers?)\b/i.test(q) && !NEEDS_WORDS.test(q);
export const wantsFields = (q: string) => /\b(fill\w*|form|box(es)?|fields?|enter|type|put|write|tick|check|uncheck|choose|select|my name|answer)\b/i.test(q);
export const wantsFiles = (q: string) => ASKS.merge.test(q);

const STOP = new Set(('the and for are was were what when where which who whom how why does did this that these those with from have has had can could would should you your our ' +
  'about page pages document file pdf find show tell give list all any some there here its into than then them they will shall may say says said is in on of to it me my a an or be').split(/\s+/));
const DATE = /\b(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2})/gi;
const MONEY = /([$€£₹]\s?\d|\b\d{1,3}(,\d{3})*\.\d{2}\b)/g;

export interface Picked {
  pages: AskPage[];
  /** pages whose words were longer than what could be sent */
  cut: number[];
  /** pages that were wanted but have no words (pictures) */
  scans: number[];
  /** none | all | said (the pages in the question) | spread (samples of a long document) | match (pages that match the words) */
  how: 'none' | 'all' | 'said' | 'spread' | 'match';
}

export function pickPages(question: string, texts: string[], current: number, marked = ''): Picked {
  const count = texts.length;
  const said = pagesIn(question, count, current);
  const onePage = /\b(translat\w*|explain\w*|simpler|simple words|in plain)\b/i.test(question) && !/\b(document|whole|everything|all pages|file|pdf|contract|letter)\b/i.test(question);
  let target: number[] | null = said.length ? said : null;
  if (!target && (onePage || (marked && /\b(this|mean\w*)\b/i.test(question)))) target = [current];
  const none: Picked = { pages: [], cut: [], scans: [], how: 'none' };
  if (isPageWork(question)) return none;
  const want = target || texts.map((_, i) => i + 1);
  const has = (n: number) => texts[n - 1].replace(/\s/g, '').length >= NO_TEXT;
  const scans = want.filter((n) => !has(n)), good = want.filter(has);
  const take = (list: number[], budget: number): Picked => {
    const pages: AskPage[] = [], cut: number[] = [];
    let left = LIMITS.chars;
    for (const n of list) {
      if (pages.length >= LIMITS.pages || left < 200) break;
      const full = texts[n - 1], t = full.slice(0, Math.min(budget, left, LIMITS.perPage));
      if (t.length < full.length) cut.push(n);
      left -= t.length;
      pages.push({ n, text: t });
    }
    pages.sort((a, b) => a.n - b.n);
    return { pages, cut: cut.sort((a, b) => a - b), scans, how: target ? 'said' : 'all' };
  };
  if (good.length <= LIMITS.pages && good.reduce((s, n) => s + Math.min(texts[n - 1].length, LIMITS.perPage), 0) <= LIMITS.chars) return take(good, LIMITS.perPage);
  if (target) return take(good, Math.max(1500, Math.floor(LIMITS.chars / Math.min(good.length, LIMITS.pages))));

  const spread = (): Picked => {
    const k = Math.min(LIMITS.pages, good.length);
    const list = Array.from({ length: k }, (_, i) => good[k === 1 ? 0 : Math.round((i * (good.length - 1)) / (k - 1))]);
    return { ...take(list, Math.floor(LIMITS.chars / k)), how: 'spread' };
  };
  if (/\b(summar\w*|overview|main points|gist|what is this|translat\w*)\b/i.test(question)) return spread();
  const words = [...new Set((question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !STOP.has(w)))];
  const low = good.map((n) => texts[n - 1].toLowerCase());
  const weight = words.map((w) => { const f = low.filter((t) => t.includes(w)).length; return f ? Math.log(1 + good.length / f) : 0; });
  const score = good.map((n, i) => {
    let s = words.reduce((sum, w, k) => sum + weight[k] * Math.min(3, low[i].split(w).length - 1), 0);
    if (/\bdates?\b|\bwhen\b|\bdue\b|\bdeadline/i.test(question)) s += Math.min(5, (texts[n - 1].match(DATE) || []).length) * 0.5;
    if (/\bamounts?\b|\btotals?\b|\bprices?\b|\bmoney\b|\bhow much\b|\bcost\w*|\bpa(y|id)\b/i.test(question)) s += Math.min(5, (texts[n - 1].match(MONEY) || []).length) * 0.5;
    return { n, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.n - b.n);
  if (!score.length) return spread();
  return { ...take(score.map((x) => x.n), LIMITS.perPage), how: 'match' };
}

/** [1,2,3,7] -> "1-3, 7" */
export function ranges(list: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (list[j + 1] === list[j] + 1) j++;
    out.push(j - i > 1 ? `${list[i]}-${list[j]}` : list.slice(i, j + 1).join(', '));
    i = j;
  }
  return out.join(', ');
}
export const pagesWord = (list: number[]) => `page${list.length === 1 ? '' : 's'} ${ranges(list)}`;

/** what the person is told was read; '' when there is nothing worth saying */
export function readLabel(p: Picked, count: number): string {
  if (!p.pages.length) return '';
  const list = p.pages.map((x) => x.n);
  let s = list.length === count ? (count === 1 ? 'I read the page' : `I read all ${count} pages`) : `I read ${pagesWord(list)} of ${count}`;
  if (p.how === 'spread') s += ' (samples from the whole document; it is too long to send all of it)';
  else if (p.how === 'match') s += ' (the ones that best match your words)';
  if (p.cut.length) s += p.cut.length === list.length && list.length > 1 ? '. Only the start of each was read' : `. Only the start of ${pagesWord(p.cut)} was read`;
  if (p.scans.length) s += `. No words on ${pagesWord(p.scans)} (pictures)`;
  return s + '.';
}

export interface PlanContext { question: string; pageCount: number; fields: { id: number; type: string; options: string[] }[]; files: number[] }

/** Keep only actions that are on the list, ask for what the person asked, and only name pages, boxes and files that exist. */
export function checkActions(raw: unknown, c: PlanContext): AskAction[] {
  const out: AskAction[] = [];
  let moves = false;
  const pages = (v: unknown): number[] | null => Array.isArray(v) && v.length && v.every((n) => Number.isInteger(n) && n >= 1 && n <= c.pageCount)
    ? [...new Set(v as number[])].sort((a, b) => a - b) : null;
  for (const a of Array.isArray(raw) ? (raw as any[]).slice(0, 6) : []) {
    if (!a || typeof a !== 'object' || !Object.hasOwn(ASKS, a.kind) || !ASKS[a.kind as AskAction['kind']].test(c.question)) continue;
    const structural = ['delete', 'move', 'merge', 'extract'].includes(a.kind);
    if (structural && moves) continue;
    let x: AskAction | null = null;
    if (a.kind === 'rotate') { const p = pages(a.pages); if (p && [90, -90, 180].includes(a.degrees)) x = { kind: a.kind, pages: p, degrees: a.degrees }; }
    else if (a.kind === 'delete' || a.kind === 'extract') { const p = pages(a.pages); if (p && !(a.kind === 'delete' && p.length >= c.pageCount)) x = { kind: a.kind, pages: p }; }
    else if (a.kind === 'move') { const p = pages(a.pages); if (p && p.length < c.pageCount && Number.isInteger(a.after) && a.after >= 0 && a.after <= c.pageCount) x = { kind: 'move', pages: p, after: a.after }; }
    else if (a.kind === 'merge') { if (Array.isArray(a.files) && a.files.length && a.files.every((n: unknown) => c.files.includes(n as number))) x = { kind: 'merge', files: [...new Set(a.files as number[])] }; }
    else if (a.kind === 'page_numbers') {
      if (['bottom-center', 'bottom-right', 'top-right'].includes(a.where) && ['n', 'page n', 'n of total'].includes(a.format) && Number.isInteger(a.start) && a.start >= 0 && a.start <= 100000) x = { kind: 'page_numbers', where: a.where, format: a.format, start: a.start };
    } else if (a.kind === 'watermark') { const p = pages(a.pages); if (p && typeof a.text === 'string' && /^[\u0020-\u007e\u00a0-\u00ff]{1,60}$/.test(a.text)) x = { kind: 'watermark', text: a.text, pages: p }; }
    else if (a.kind === 'highlight') {
      const words = Array.isArray(a.words) ? a.words.filter((w: unknown) => typeof w === 'string' && w.trim().length >= 2 && w.length <= 80).slice(0, 10) : [];
      if (words.length) x = { kind: 'highlight', words };
    } else if (a.kind === 'fill') {
      const fields = (Array.isArray(a.fields) ? a.fields : []).filter((f: any) => {
        const box = f && c.fields.find((y) => y.id === f.field);
        if (!box) return false;
        if (box.type === 'check') return typeof f.value === 'boolean';
        if (box.type === 'text') return typeof f.value === 'string' && f.value.length <= 500;
        return box.options.includes(f.value);
      });
      if (fields.length) x = { kind: 'fill', fields };
    } else if (a.kind === 'sign') x = { kind: 'sign', who: a.who === 'others' ? 'others' : 'me' };
    if (x) { out.push(x); moves = moves || structural; }
  }
  return out;
}
