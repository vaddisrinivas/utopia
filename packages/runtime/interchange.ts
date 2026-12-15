import type { A2uiFunction } from "../../src/a2ui";
import { FORMATS, readFile, writeFile } from "../../packages/import/formats";

/** File formats as app functions (packages/import/formats.ts): `readFile(format, text)` → rows to `add` to a list, `writeFile(format, list)` → the file's text (base64 for a binary format such as fit). A bad file answers [] / "". */
export const interchangeFunctions: Record<string, A2uiFunction> = {
  readFile: { returnType: "any", run: ({ format, text }) => { try { return readFile(String(format), String(text ?? "")); } catch { return []; } } },
  writeFile: { returnType: "string", run: ({ format, list }) => { try { return writeFile(String(format), (Array.isArray(list) ? list : []) as Record<string, unknown>[]); } catch { return ""; } } },
  fileFormats: { returnType: "any", run: () => Object.values(FORMATS).map((f) => ({ label: f.label, value: f.id, ext: f.ext, mime: f.mime, write: !!f.write })) },
};
