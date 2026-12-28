import { parse } from 'yaml';

// 檔案開頭以 --- 起始、以獨立一行 --- 結束的區塊（容許 BOM、CRLF、區塊為空，以及結尾 --- 後無換行）
const FRONTMATTER_PATTERN = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:(?<=\n)|\r?\n)---[ \t]*(?:\r?\n|$)/;

/**
 * 解析文字開頭的 YAML front matter
 *
 * 僅支援 YAML，且不會執行內容中的任何程式碼。日期（如 2021-03-08）保留為字串，不轉為 Date。
 *
 * @param {string} text - 檔案全文
 * @returns {{ data: object, content: string }} 沒有 front matter 時，data 為空物件、content 為原文
 * @throws {Error} YAML 語法錯誤，或 front matter 不是「鍵: 值」結構時
 */
export function parseFrontmatter(text) {
  const match = FRONTMATTER_PATTERN.exec(text);
  if (!match) return { data: {}, content: text };

  const data = parse(match[1]) ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('front matter 必須是「鍵: 值」結構');
  }

  return { data, content: text.slice(match[0].length) };
}
