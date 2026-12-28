/**
 * 從三峽校區學生議會的「法規資料庫」備份共通法規與三峽校區法規。
 *
 * 備份結果僅供備查，不是正式資料；條文以正式公布版本為準。
 *
 * - 每部法規存成 data/statutes/{四位數代碼}.md，front matter 的 parliamentCode 記錄學生議會的法規代碼（如 L013）。
 * - 端點出現尚未編列四位數代碼的新法規時，先以學生議會代碼存檔（如 L049.md）並發出警告，不列入清單；
 *   編好代碼後把檔案改名即可，之後會依 parliamentCode 對應。
 * - 沒有 parliamentCode 的檔案（臺北校區法規、草案等）一律不更動；任何檔案都不會被刪除。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { stringify } from 'yaml';
import { parseFrontmatter } from './lib/parseFrontmatter.mjs';

const API_URL =
  process.env.STATUTES_API_URL ||
  'https://script.google.com/macros/s/AKfycbwERts4CSlpOUcxT4I0fINYVNyhsKGZC4VaY54m0Q2W6SmaLj1c8Eo_C8WGuEnFkupB/exec?action=data';

const DATA_DIR = path.join(process.cwd(), 'data');
const STATUTES_DIR = path.join(DATA_DIR, 'statutes');
const LIST_PATH = path.join(DATA_DIR, 'statute-list.json');

/** 要備份的類別（各系學會法規不在範圍內） */
const REGIONS = ['跨校區共通性法規', '三峽校區法規'];
const STATUS = { 現行: 'active', 已廢止: 'abandoned' };
/** 端點的法規數量少於已備份數量的這個比例時，視為異常並中止 */
const MIN_RATIO = 0.9;

const HEADING = /^第[一二三四五六七八九十百千零]+[編章節款項目](?:\s*之\s*[一二三四五六七八九十]+)?(?:\s|$)/;
// 條號後面須結束、接空白或條旨；「第二十三條至第三十四條有關…」這類引用是項，不是條號
const NUMBER = '(?:\\d+|[一二三四五六七八九十百零]+)';
const ARTICLE = new RegExp(`^第\\s*${NUMBER}\\s*條(?:\\s*之\\s*${NUMBER})?(?:$|[\\s（(【])`);
const SUBPARAGRAPH = /^[一二三四五六七八九十]+、/;
const ITEM = /^[（(][一二三四五六七八九十]+[)）]/;

function warn(message) {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `⚠️ ${message}`);
}

/** 移除 HTML 標籤：網站會把沿革當成 HTML 輸出，外部來源的內容不應帶有標籤 */
const stripTags = (text) => String(text ?? '').replace(/<\/?[a-z!][^>]*>/gi, '');

/**
 * 轉成本儲存庫的內文格式：移除空行，「項」以一個全形空白開頭，其餘不縮排
 * @param {string} text
 */
export function formatContent(text) {
  const lines = stripTags(text)
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  // 部分法規在最前面多了一行「全文」，不是條文
  if (lines[0] === '全文') lines.shift();

  return lines
    .map((line) => {
      if (ITEM.test(line)) return line.replace(/^\((.+?)\)/, '（$1）');
      const isStructural = [HEADING, ARTICLE, SUBPARAGRAPH].some((re) => re.test(line));
      return isStructural ? line : `　${line}`;
    })
    .join('\n');
}

/**
 * 端點的沿革沒有公文連結。把既有檔案中的連結，依公文字號的數字部分套回新的沿革文字。
 * 無法對應的連結（例如「查看該版本」）列在 lost。
 * @param {string[]} texts - 端點的沿革
 * @param {string[]} previous - 既有檔案的沿革
 */
export function restoreLinks(texts, previous) {
  const lost = [];
  const result = [...texts];
  for (const [, attrs, label] of previous.join('\n').matchAll(/<a\s([^>]*)>(.*?)<\/a>/g)) {
    const number = /\d{6,}/.exec(label)?.[0];
    const pattern = number && new RegExp(`[^（(，、；：。>\\s]*${number}號?[^）)，、；：。<\\s]*`);
    const index = pattern ? result.findIndex((text) => pattern.test(text)) : -1;
    if (index === -1) lost.push(label);
    else result[index] = result[index].replace(pattern, (match) => `<a ${attrs}>${match}</a>`);
  }
  return { history: result, lost };
}

/**
 * 決定法規簡稱：全稱未變時沿用既有簡稱；否則採端點的簡稱，三峽校區法規補上「三峽校區」
 */
function resolveShortTitle(law, existing) {
  if (existing?.titleFull === law.name && existing.titleShort) return existing.titleShort;
  const short = String(law.short || law.name).trim();
  return law.name.includes('三峽校區') && !short.includes('三峽校區') ? `三峽校區${short}` : short;
}

/** 檢查端點回傳的資料，有任何問題就拋出錯誤，不寫入檔案 */
export function validate(payload, trackedCount) {
  if (payload?.ok !== true || !Array.isArray(payload.laws) || !Array.isArray(payload.history)) {
    throw new Error('端點回傳的資料結構不符預期');
  }

  const laws = payload.laws.filter((law) => REGIONS.includes(law.region));
  const seen = new Set();
  for (const law of laws) {
    if (!/^L\d{3,}$/.test(law.id)) throw new Error(`法規代碼格式不符：${law.id}`);
    if (seen.has(law.id)) throw new Error(`法規代碼重複：${law.id}`);
    seen.add(law.id);
    if (!law.name) throw new Error(`${law.id} 沒有法規名稱`);
    if (!/^\d{4}\/\d{2}\/\d{2}$/.test(law.date)) throw new Error(`${law.id} 的異動日期格式不符：${law.date}`);
    if (!formatContent(law.text)) throw new Error(`${law.id} 沒有內文`);
  }

  if (laws.length === 0 || laws.length < trackedCount * MIN_RATIO) {
    throw new Error(`法規數量異常：已備份 ${trackedCount} 部，端點只有 ${laws.length} 部`);
  }
  return laws;
}

/**
 * 產生一部法規的檔案內容
 * @param {object} law - 端點的法規
 * @param {object[]} historyRows - 該法規的沿革
 * @param {object} [existing] - 既有檔案的 front matter
 */
export function buildStatute(law, historyRows, existing) {
  // 日期不可考者排在最前面，其餘依日期先後排列
  const rows = historyRows.filter((row) => row.text).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const texts = rows.map((row) => stripTags(row.text).replace(/\s*\n\s*/g, ' ').trim());
  const previous = (existing?.history ?? []).filter(Boolean).map(String);
  const restored = restoreLinks(texts, previous);

  const modifiedDate = law.date.replaceAll('/', '-');
  // 端點不區分「制定」與「訂定」，日期未變時沿用既有的異動類別
  const modifiedType =
    existing?.modifiedDate === modifiedDate && existing.modifiedType
      ? existing.modifiedType
      : rows.at(-1)?.type || '';

  // 有連結無法套回時（例如法院法規的歷史版本連結），保留既有沿革，只補上之後的異動
  const history = restored.lost.length
    ? [...previous, ...texts.filter((_, i) => (rows[i].date || '').replaceAll('/', '-') > existing.modifiedDate)]
    : restored.history;

  const frontmatter = {
    titleFull: law.name,
    titleShort: resolveShortTitle(law, existing),
    modifiedType,
    modifiedDate,
    status: STATUS[law.status],
    parliamentCode: law.id,
    history,
  };
  const yaml = stringify(frontmatter, { lineWidth: 0 });
  return `---\n${yaml}---\n\n${formatContent(law.text)}\n`;
}

/** 讀取既有檔案的 front matter */
function readExisting() {
  return fs
    .readdirSync(STATUTES_DIR)
    .filter((file) => /^(?:\d{4}|L\d{3,})\.md$/.test(file))
    .map((file) => {
      const text = fs.readFileSync(path.join(STATUTES_DIR, file), 'utf8');
      return { file, text, data: parseFrontmatter(text).data };
    });
}

/** 產生清單：[[四位數代碼, 簡稱], ...]，不含尚未編號與沒有簡稱的檔案 */
function buildList(files) {
  const list = files
    .filter(({ file, data }) => /^\d{4}\.md$/.test(file) && data.titleShort)
    .map(({ file, data }) => [parseInt(file, 10), data.titleShort])
    .sort((a, b) => a[0] - b[0]);
  return JSON.stringify(list, null, 2);
}

async function fetchPayload(attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(API_URL, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      if (i >= attempts) throw new Error(`無法讀取法規資料庫：${error.message}`);
      console.warn(`第 ${i} 次讀取失敗（${error.message}），稍後重試`);
      await new Promise((resolve) => setTimeout(resolve, i * 5_000));
    }
  }
}

async function main() {
  const existing = readExisting();
  const byCode = new Map(
    existing.filter(({ data }) => data.parliamentCode).map((entry) => [entry.data.parliamentCode, entry])
  );
  const payload = await fetchPayload();
  const laws = validate(payload, byCode.size);

  // 草稿等未知狀態不備份
  const publishable = laws.filter((law) => {
    if (STATUS[law.status]) return true;
    warn(`${law.id} ${law.name} 的狀態為「${law.status}」，略過`);
    return false;
  });

  // 全部產生完畢後才寫入，避免只更新一半
  const writes = publishable.map((law) => {
    const entry = byCode.get(law.id);
    const rows = payload.history.filter((row) => row.id === law.id);
    const text = buildStatute(law, rows, entry?.data);
    if (!entry || !/^\d{4}\.md$/.test(entry.file)) warn(`${law.id} ${law.name} 尚未編列四位數代碼，未列入清單`);
    return { file: entry?.file ?? `${law.id}.md`, text, previous: entry?.text };
  });

  const ids = new Set(laws.map((law) => law.id));
  for (const [code, { file }] of byCode) {
    if (!ids.has(code)) warn(`端點已沒有 ${code}（${file}），保留既有備份`);
  }

  const changed = writes.filter(({ text, previous }) => text !== previous);
  for (const { file, text } of changed) {
    fs.writeFileSync(path.join(STATUTES_DIR, file), text, 'utf8');
    console.log(`更新 ${file}`);
  }

  const list = buildList(readExisting());
  if (list !== fs.readFileSync(LIST_PATH, 'utf8')) fs.writeFileSync(LIST_PATH, list, 'utf8');
  console.log(`共 ${writes.length} 部法規，${changed.length} 部有異動`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(process.env.GITHUB_ACTIONS ? `::error::${error.message}` : `❌ ${error.message}`);
    process.exit(1);
  });
}
