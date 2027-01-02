/**
 * Giữ lại dòng tiêu đề + các dòng có mã trong `codes` của file .xlsx KiotViet, bỏ các dòng khác.
 * Sửa thẳng trên XML để giữ nguyên định dạng ô và mẫu cột mà KiotViet kiểm tra khi Import.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const unesc = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const texts = (xml: string) => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unesc(m[1])).join("");
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function filterRows(file: Uint8Array, codes: string[]): Uint8Array {
  const zip = unzipSync(file);
  const read = (p: string) => (zip[p] ? strFromU8(zip[p]) : "");

  // sheet đầu tiên theo workbook.xml (cũng là sheet web đọc)
  const rid = attr(read("xl/workbook.xml").match(/<(?:\w+:)?sheet\s[^>]*>/)?.[0] ?? "", "r:id");
  const rel = [...read("xl/_rels/workbook.xml.rels").matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, "Id") === rid);
  const target = rel ? attr(rel, "Target")! : "";
  const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  const xml = read(path);
  if (!xml) throw new Error("không tìm thấy bảng dữ liệu trong file");

  const shared = [...read("xl/sharedStrings.xml").matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => texts(m[1]));
  const cells = (row: string) => new Map([...row.matchAll(/<(?:\w+:)?c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)].map((m) => {
    const v = m[2]?.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1] ?? "";
    const t = attr(m[1], "t");
    return [(attr(m[1], "r") ?? "").replace(/\d+/g, ""), (t === "s" ? shared[Number(v)] ?? "" : t === "inlineStr" ? texts(m[2] ?? "") : unesc(v)).trim()] as const;
  }));

  const want = new Set(codes);
  const taken = new Set<string>();
  let col: string | null = null, n = 0;
  const out = xml.replace(/<((?:\w+:)?row)(\s[^>]*?)?(?:\/>|>[\s\S]*?<\/\1>)/g, (row) => {
    const c = cells(row);
    if (col === null) {
      const h = [...c].find(([, v]) => plain(v) === "ma hang");
      if (h) col = h[0]; // tới dòng tiêu đề thì giữ hết
    } else {
      const code = (c.get(col) ?? "").toUpperCase();
      if (!want.has(code) || taken.has(code)) return "";
      taken.add(code);
    }
    n++;
    return row.replace(/^(<(?:\w+:)?row\b[^>]*?\sr=")\d+"/, `$1${n}"`)
      .replace(/(<(?:\w+:)?c\b[^>]*?\sr="[A-Z]+)\d+"/g, `$1${n}"`)
      .replace(/<((?:\w+:)?f)(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/\1>)/g, ""); // công thức → giữ giá trị đã tính
  });
  if (col === null) throw new Error("không thấy cột Mã hàng");
  const missing = codes.filter((c) => !taken.has(c));
  if (missing.length) throw new Error(`không tìm thấy dòng của ${missing.slice(0, 5).join(", ")}`);

  const ref = (s: string) => s.replace(/(\sref="[A-Z]+\d+:[A-Z]+)\d+"/g, `$1${n}"`);
  zip[path] = strToU8(out.replace(/<(?:\w+:)?(?:dimension|autoFilter)\s[^>]*>/g, ref));
  for (const p of Object.keys(zip)) if (/^xl\/tables\/[^/]+\.xml$/.test(p)) zip[p] = strToU8(ref(read(p)));
  if (zip["xl/calcChain.xml"]) {
    delete zip["xl/calcChain.xml"];
    for (const p of ["[Content_Types].xml", "xl/_rels/workbook.xml.rels"]) zip[p] = strToU8(read(p).replace(/<[^<>]*calcChain[^<>]*\/>/g, ""));
  }
  return zipSync(zip);
}
