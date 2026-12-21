// Spreadsheets: read XLSX (OOXML), ODS (OpenDocument) and XLS (BIFF8 inside an OLE compound file) into rows
// of text; write a simple XLSX. Zip containers use fflate; everything else is parsed here.
import { UserError } from "@utopia/util/say";
import { strToU8, unzipSync, zipSync } from "fflate";
import { elements, escAttr, escText, parseXml, textOf, type XEl } from "./dataXml";

export type Sheet = { name: string; rows: string[][] };
const local = (n: string) => n.replace(/^[^:]*:/, "");
const kids = (e: XEl, name?: string) => e.kids.filter((k): k is XEl => k.type === "el" && (!name || local(k.name) === name));
const num = (v: number) => String(+v.toPrecision(15));
const pad = (rows: string[][]) => { while (rows.length && rows[rows.length - 1].every((c) => c === "")) rows.pop(); const w = Math.max(0, ...rows.map((r) => r.length)); return rows.map((r) => [...r, ...Array(w - r.length).fill("")]); };

/** Excel serial date → ISO text (1900 or 1904 date system). */
function serialDate(v: number, date1904 = false, kind: "date" | "time" | "datetime" = "datetime") {
  const ms = Math.round((v + (date1904 ? 1462 : 0) - 25569) * 86400000), d = new Date(ms), iso = d.toISOString();
  if (kind === "time" || (v < 1 && v >= 0 && kind !== "date")) return iso.slice(11, 19);
  if (kind === "date" || ms % 86400000 === 0) return iso.slice(0, 10);
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}
const BUILTIN_DATE = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]), BUILTIN_TIME = new Set([18, 19, 20, 21, 32, 33, 45, 46, 47, 55, 56]);
function fmtKind(id: number, code?: string): "date" | "time" | "datetime" | undefined {
  if (BUILTIN_DATE.has(id)) return id === 22 ? "datetime" : "date";
  if (BUILTIN_TIME.has(id)) return "time";
  if (!code) return;
  const c = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  const d = /[yd]/i.test(c) || /m{3,}/i.test(c), t = /[hs]/i.test(c);
  return d && t ? "datetime" : d ? "date" : t ? "time" : undefined;
}

export function readWorkbook(data: Uint8Array): Sheet[] {
  if (data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0) return readXls(data);
  if (data[0] !== 0x50 || data[1] !== 0x4b) throw new UserError("Not an XLSX, ODS or XLS workbook");
  const files = unzipSync(data), text = (p: string) => (files[p] ? new TextDecoder().decode(files[p]) : undefined);
  if (files["content.xml"] && text("mimetype")?.includes("opendocument.spreadsheet")) return readOds(text("content.xml")!);
  if (!files["xl/workbook.xml"]) throw new UserError("Not an XLSX, ODS or XLS workbook");
  return readXlsx(text);
}

function readXlsx(text: (p: string) => string | undefined): Sheet[] {
  const wb = parseXml(text("xl/workbook.xml")!), rels = parseXml(text("xl/_rels/workbook.xml.rels") ?? "<r/>");
  const target = new Map(elements(rels).filter((e) => local(e.name) === "Relationship").map((e) => [e.attrs.Id, e.attrs.Target]));
  const date1904 = elements(wb).some((e) => local(e.name) === "workbookPr" && /^(1|true)$/.test(e.attrs.date1904 ?? ""));
  const sst = text("xl/sharedStrings.xml") ? kids([...elements(parseXml(text("xl/sharedStrings.xml")!))].find((e) => local(e.name) === "sst")!, "si").map((si) => elements(si).filter((e) => local(e.name) === "t" && !elements(si).some((p) => local(p.name) === "rPh" && elements(p).includes(e))).map(textOf).join("")) : [];
  const kinds: ("date" | "time" | "datetime" | undefined)[] = [];
  if (text("xl/styles.xml")) {
    const st = elements(parseXml(text("xl/styles.xml")!)), codes = new Map(st.filter((e) => local(e.name) === "numFmt").map((e) => [+e.attrs.numFmtId, e.attrs.formatCode]));
    const xfs = st.find((e) => local(e.name) === "cellXfs");
    if (xfs) for (const xf of kids(xfs, "xf")) kinds.push(fmtKind(+(xf.attrs.numFmtId ?? 0), codes.get(+(xf.attrs.numFmtId ?? 0))));
  }
  return elements(wb).filter((e) => local(e.name) === "sheet").map((sh) => {
    const rid = Object.entries(sh.attrs).find(([k]) => local(k) === "id")?.[1] ?? "", t = target.get(rid) ?? "";
    const path = t.startsWith("/") ? t.slice(1) : `xl/${t}`.replace(/\/[^/]+\/\.\.\//g, "/");
    const xml = text(path);
    const rows: string[][] = [];
    if (xml) {
      let r = 0;
      for (const row of elements(parseXml(xml)).filter((e) => local(e.name) === "row")) {
        r = row.attrs.r ? +row.attrs.r - 1 : r;
        const out: string[] = [];
        let c = 0;
        for (const cell of kids(row, "c")) {
          if (cell.attrs.r) { const m = /^([A-Z]+)/.exec(cell.attrs.r)!; c = [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; }
          const v = kids(cell, "v")[0], ty = cell.attrs.t ?? "n", raw = v ? textOf(v) : "";
          let val = "";
          if (ty === "s") val = sst[+raw] ?? "";
          else if (ty === "inlineStr") val = elements(cell).filter((e) => local(e.name) === "t").map(textOf).join("");
          else if (ty === "b") val = raw === "1" ? "TRUE" : "FALSE";
          else if (ty === "str" || ty === "e" || ty === "d") val = raw;
          else if (raw !== "") { const k = kinds[+(cell.attrs.s ?? 0)]; val = k ? serialDate(+raw, date1904, k) : num(+raw); }
          out[c] = val; c++;
        }
        rows[r] = Array.from(out, (x) => x ?? "");
        r++;
      }
    }
    return { name: sh.attrs.name, rows: pad(Array.from(rows, (x) => x ?? [])) };
  });
}

function readOds(xml: string): Sheet[] {
  const doc = parseXml(xml);
  const cellText = (e: XEl): string => kids(e, "p").map((p) => para(p)).join("\n");
  const para = (e: XEl): string => e.kids.map((k) => (k.type === "text" ? k.value : k.type !== "el" ? "" : local(k.name) === "s" ? " ".repeat(+(k.attrs["text:c"] ?? 1)) : local(k.name) === "tab" ? "\t" : local(k.name) === "line-break" ? "\n" : para(k))).join("");
  return elements(doc).filter((e) => local(e.name) === "table" && e.name.startsWith("table:")).map((t) => {
    const rows: string[][] = [];
    let pendingRows = 0;
    const rowEls = elements(t).filter((e) => local(e.name) === "table-row");
    for (const row of rowEls) {
      const out: string[] = [];
      let pendingCells = 0;
      for (const c of kids(row).filter((k) => /^(table-cell|covered-table-cell)$/.test(local(k.name)))) {
        const rep = +(c.attrs["table:number-columns-repeated"] ?? 1), ty = c.attrs["office:value-type"];
        const v = ty === "float" || ty === "percentage" || ty === "currency" ? num(+c.attrs["office:value"]) : ty === "date" ? c.attrs["office:date-value"].replace("T00:00:00", "").replace("T", " ") : ty === "time" ? c.attrs["office:time-value"].replace(/^PT(\d+)H(\d+)M(\d+)(\.\d+)?S$/, (_, h, m, s) => `${h.padStart(2, "0")}:${m.padStart(2, "0")}:${s.padStart(2, "0")}`) : ty === "boolean" ? c.attrs["office:boolean-value"].toUpperCase() : cellText(c);
        if (v === "") { pendingCells += rep; continue; }
        for (; pendingCells; pendingCells--) out.push("");
        for (let k = 0; k < Math.min(rep, 1024); k++) out.push(v);
      }
      const rep = +(row.attrs["table:number-rows-repeated"] ?? 1);
      if (!out.length) { pendingRows += rep; continue; }
      for (; pendingRows; pendingRows--) rows.push([]);
      for (let k = 0; k < Math.min(rep, 65536); k++) rows.push([...out]);
    }
    return { name: t.attrs["table:name"] ?? "Sheet", rows: pad(rows) };
  });
}

// ---- XLS: OLE compound file + BIFF8 ----
function cfbStream(b: Uint8Array, want: string[]): Uint8Array {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), SS = 1 << dv.getUint16(0x1e, true), MS = 1 << dv.getUint16(0x20, true);
  const sector = (n: number) => b.subarray((n + 1) * SS, (n + 2) * SS);
  const difat: number[] = [];
  for (let i = 0; i < 109; i++) difat.push(dv.getInt32(0x4c + i * 4, true));
  for (let d = dv.getInt32(0x44, true), g = 0; d >= 0 && g < 1e5; g++) { const s = sector(d), sd = new DataView(s.buffer, s.byteOffset, SS); for (let i = 0; i < SS / 4 - 1; i++) difat.push(sd.getInt32(i * 4, true)); d = sd.getInt32(SS - 4, true); }
  const fat: number[] = [];
  for (const f of difat.filter((x) => x >= 0)) { const s = sector(f), sd = new DataView(s.buffer, s.byteOffset, SS); for (let i = 0; i < SS / 4; i++) fat.push(sd.getInt32(i * 4, true)); }
  const chain = (start: number, table: number[]) => { const out: number[] = []; for (let s = start, g = 0; s >= 0 && g < table.length + 1; g++) { out.push(s); s = table[s]; } return out; };
  const read = (start: number) => { const ss = chain(start, fat), out = new Uint8Array(ss.length * SS); ss.forEach((s, i) => out.set(sector(s), i * SS)); return out; };
  const dir = read(dv.getInt32(0x30, true)), dd = new DataView(dir.buffer);
  const entries = Array.from({ length: dir.length / 128 }, (_, i) => {
    const o = i * 128, nl = dd.getUint16(o + 64, true);
    let name = ""; for (let k = 0; k < Math.max(0, nl - 2); k += 2) name += String.fromCharCode(dd.getUint16(o + k, true));
    return { name, type: dir[o + 66], start: dd.getInt32(o + 116, true), size: dd.getUint32(o + 120, true) };
  });
  const e = entries.find((x) => x.type === 2 && want.includes(x.name));
  if (!e) throw new UserError("This XLS file has no Workbook stream");
  if (e.size >= dv.getUint32(0x38, true)) return read(e.start).subarray(0, e.size);
  const mini = read(entries[0].start), mf = read(dv.getInt32(0x3c, true)), md = new DataView(mf.buffer), minifat = Array.from({ length: mf.length / 4 }, (_, i) => md.getInt32(i * 4, true));
  const ss = chain(e.start, minifat), out = new Uint8Array(ss.length * MS);
  ss.forEach((s, i) => out.set(mini.subarray(s * MS, (s + 1) * MS), i * MS));
  return out.subarray(0, e.size);
}

function readXls(file: Uint8Array): Sheet[] {
  const wb = cfbStream(file, ["Workbook", "Book"]), dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
  type Rec = { type: number; at: number; len: number };
  const recs: Rec[] = [];
  for (let p = 0; p + 4 <= wb.length; ) { const type = dv.getUint16(p, true), len = dv.getUint16(p + 2, true); recs.push({ type, at: p + 4, len }); p += 4 + len; }
  if (!recs.length || recs[0].type !== 0x809 || dv.getUint16(recs[0].at, true) !== 0x600) throw new UserError("Only Excel 97-2003 (BIFF8) .xls files are supported");
  const latin = (o: number, n: number) => String.fromCharCode(...wb.subarray(o, o + n));
  const wide = (o: number, n: number) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(o + i * 2, true)); return s; };
  const ustr = (o: number, lenBytes: 1 | 2): [string, number] => { const n = lenBytes === 1 ? wb[o] : dv.getUint16(o, true), f = wb[o + lenBytes], rich = f & 8, ext = f & 4; let p = o + lenBytes + 1; const runs = rich ? dv.getUint16(p, true) : 0; if (rich) p += 2; const extLen = ext ? dv.getUint32(p, true) : 0; if (ext) p += 4; const s = f & 1 ? wide(p, n) : latin(p, n); p += n * (f & 1 ? 2 : 1) + runs * 4 + extLen; return [s, p - o]; };
  const rk = (v: number) => { let x: number; if (v & 2) x = v >> 2; else { const b = new DataView(new ArrayBuffer(8)); b.setInt32(0, v & ~3, false); x = b.getFloat64(0, false); } return v & 1 ? x / 100 : x; };
  const sst: string[] = [], formats = new Map<number, string>(), xfKinds: ("date" | "time" | "datetime" | undefined)[] = [], sheets: { name: string; pos: number }[] = [];
  let date1904 = false;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.type === 0x0a) break;
    if (r.type === 0x22) date1904 = dv.getUint16(r.at, true) === 1;
    else if (r.type === 0x41e) formats.set(dv.getUint16(r.at, true), ustr(r.at + 2, 2)[0]);
    else if (r.type === 0xe0) { const id = dv.getUint16(r.at + 2, true); xfKinds.push(fmtKind(id, formats.get(id))); }
    else if (r.type === 0x85) sheets.push({ name: ustr(r.at + 6, 1)[0], pos: dv.getUint32(r.at, true) });
    else if (r.type === 0xfc) {
      // strings may run across CONTINUE records; each continuation restarts with a char-width flag
      const segs = [r]; while (recs[i + 1]?.type === 0x3c) segs.push(recs[++i]);
      let si = 0, p = r.at + 8;
      const total = dv.getUint32(r.at + 4, true);
      const ensure = () => { if (p >= segs[si].at + segs[si].len && si + 1 < segs.length) { si++; p = segs[si].at; } };
      const u8 = () => { ensure(); return wb[p++]; }, u16 = () => u8() | (u8() << 8), u32 = () => (u16() | (u16() << 16)) >>> 0;
      for (let k = 0; k < total; k++) {
        const n = u16(); let f = u8();
        const runs = f & 8 ? u16() : 0, ext = f & 4 ? u32() : 0;
        let s = "";
        while (s.length < n) {
          if (p >= segs[si].at + segs[si].len) { if (++si >= segs.length) break; p = segs[si].at; f = wb[p++]; }
          const left = segs[si].at + segs[si].len - p, take = Math.min(n - s.length, f & 1 ? left >> 1 : left);
          s += f & 1 ? wide(p, take) : latin(p, take); p += take * (f & 1 ? 2 : 1);
        }
        for (let skip = runs * 4 + ext; skip > 0; skip--) u8();
        sst.push(s);
      }
    }
  }
  return sheets.map(({ name, pos }) => {
    const rows: string[][] = [];
    const set = (r: number, c: number, v: string) => { (rows[r] ??= [])[c] = v; };
    const numCell = (r: number, c: number, xf: number, v: number) => set(r, c, xfKinds[xf] ? serialDate(v, date1904, xfKinds[xf]) : num(v));
    let k = recs.findIndex((x) => x.at - 4 === pos);
    let pendingFormula: [number, number] | null = null;
    for (k++; k < recs.length && recs[k].type !== 0x0a; k++) {
      const { type, at, len } = recs[k], row = dv.getUint16(at, true), col = dv.getUint16(at + 2, true), xf = dv.getUint16(at + 4, true);
      if (type === 0xfd) set(row, col, sst[dv.getUint32(at + 6, true)] ?? "");
      else if (type === 0x203) numCell(row, col, xf, dv.getFloat64(at + 6, true));
      else if (type === 0x27e) numCell(row, col, xf, rk(dv.getInt32(at + 6, true)));
      else if (type === 0xbd) { const last = dv.getUint16(at + len - 2, true); for (let c = col, o = at + 4; c <= last; c++, o += 6) numCell(row, c, dv.getUint16(o, true), rk(dv.getInt32(o + 2, true))); }
      else if (type === 0x204 || type === 0xd6) set(row, col, ustr(at + 6, 2)[0]);
      else if (type === 0x205) set(row, col, wb[at + 7] ? ({ 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" } as Record<number, string>)[wb[at + 6]] ?? "#ERR" : wb[at + 6] ? "TRUE" : "FALSE");
      else if (type === 0x06) {
        if (dv.getUint16(at + 12, true) !== 0xffff) numCell(row, col, xf, dv.getFloat64(at + 6, true));
        else { const t = wb[at + 6]; if (t === 0) pendingFormula = [row, col]; else if (t === 1) set(row, col, wb[at + 8] ? "TRUE" : "FALSE"); else if (t === 2) set(row, col, "#ERR"); }
      } else if (type === 0x207 && pendingFormula) { set(pendingFormula[0], pendingFormula[1], ustr(at, 2)[0]); pendingFormula = null; }
    }
    return { name, rows: pad(Array.from(rows, (r) => Array.from(r ?? [], (x) => x ?? ""))) };
  });
}

// ---- XLSX writer ----
const colName = (c: number) => { let s = ""; for (c++; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s; return s; };

/** A one-sheet XLSX. Numeric-looking cells are stored as numbers, the first row bold when `header`. */
export function writeXlsx(rows: string[][], sheet = "Sheet1", header = true): Uint8Array {
  const cell = (v: string, r: number, c: number) => {
    const ref = `${colName(c)}${r + 1}`, s = header && r === 0 ? ' s="1"' : "";
    if (v === "") return "";
    if (/^-?(0|[1-9]\d{0,14})(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim()) && r > 0) return `<c r="${ref}"${s}><v>${v.trim()}</v></c>`;  // error-ok: a regex test or fixed label, not an error message
    if (/^(TRUE|FALSE)$/i.test(v) && r > 0) return `<c r="${ref}" t="b"${s}><v>${/^true$/i.test(v) ? 1 : 0}</v></c>`;  // error-ok: a regex test or fixed label, not an error message
    return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${escText(v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ""))}</t></is></c>`;
  };
  const xml = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const name = escAttr(sheet.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1");
  return zipSync({
    "[Content_Types].xml": xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    "_rels/.rels": xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": xml(`<workbook ${NS} xmlns:r="${R}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": xml(`<styleSheet ${NS}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`),
    "xl/worksheets/sheet1.xml": xml(`<worksheet ${NS}>${header && rows.length ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : ""}<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join("")}</row>`).join("")}</sheetData></worksheet>`),
  });
}
