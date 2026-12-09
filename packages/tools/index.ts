import "./buffer-global";
import type { Tool } from "./kit";
import { tools as text } from "./text";
import { tools as textBusiness } from "./text-business";
import { tools as dataCsv } from "./dataCsv";
import { tools as dataJson } from "./dataJson";
import { tools as dataMarkup } from "./dataMarkup";
import { tools as dataDb } from "./dataDb";
import { tools as chefQZ } from "./chef-q-z";
import { tools as chefQZEncode } from "./chef-q-z-encode";
import { tools as chefQZCipher } from "./chef-q-z-cipher";
import { tools as chefQZHash } from "./chef-q-z-hash";
import { tools as chefQZData } from "./chef-q-z-data";
import { tools as chefQZMedia } from "./chef-q-z-media";
import { tools as image } from "./image";
import { tools as imageDesign } from "./image-design";
import { tools as pdf } from "./pdf";
import { tools as filesMedia } from "./files-media";
import { tools as chefGPAsn1 } from "./chef-g-p-asn1";
import { tools as chefGPCipher } from "./chef-g-p-cipher";
import { tools as chefGPGost } from "./chef-g-p-gost";
import { tools as chefGPHash } from "./chef-g-p-hash";
import { tools as chefGPJs } from "./chef-g-p-js";
import { tools as chefGPJson } from "./chef-g-p-json";
import { tools as chefGPMath } from "./chef-g-p-math";
import { tools as chefGPMedia } from "./chef-g-p-media";
import { tools as chefGPNet } from "./chef-g-p-net";
import { tools as chefGPPgp } from "./chef-g-p-pgp";
import { tools as chefGPText } from "./chef-g-p-text";
import { tools as devCalc } from "./devutil-calc";
import { tools as devCodes } from "./devutil-codes";
import { tools as devColor } from "./devutil-color";
import { tools as devCrypto } from "./devutil-crypto";
import { tools as devDesign } from "./devutil-design";
import { tools as devDev } from "./devutil-dev";
import { tools as devEncode } from "./devutil-encode";
import { tools as devFont } from "./devutil-font";
import { tools as devMedia } from "./devutil-media";
import { tools as devPki } from "./devutil-pki";
import { tools as devScan } from "./devutil-scan";
import { tools as devSvg } from "./devutil-svg";
import { tools as devText } from "./devutil-text";
import { tools as devTime } from "./devutil-time";
import { tools as chefAFCss } from "./chef-a-f-css";
import { tools as chefAFData } from "./chef-a-f-data";
import { tools as chefAFEnigma } from "./chef-a-f-enigma";
import { tools as chefAFDev } from "./chef-a-f-dev";
import { tools as chefAFFiles } from "./chef-a-f-files";
import { tools as chefAFCrypto } from "./chef-a-f-crypto";
import { tools as chefAFText } from "./chef-a-f-text";
import { tools as chefAFFuzzy } from "./chef-a-f-fuzzy";
import { tools as chefAFDisasm } from "./chef-a-f-disasm";

// Each group file exports `tools: Tool[]`. Add the group here and each tool shows up in Discover as its own app.
const groups: Tool[][] = [text, textBusiness, dataCsv, dataJson, dataMarkup, dataDb, chefQZ, chefQZEncode, chefQZCipher, chefQZHash, chefQZData, chefQZMedia, image, imageDesign, pdf, chefAFCss, chefAFData, chefAFEnigma, chefAFDev, chefAFFiles, chefAFCrypto, chefAFText, chefAFFuzzy, chefAFDisasm, filesMedia, devCalc, devCodes, devColor, devCrypto, devDesign, devDev, devEncode, devFont, devMedia, devPki, devScan, devSvg, devText, devTime, chefGPAsn1, chefGPCipher, chefGPGost, chefGPHash, chefGPJs, chefGPJson, chefGPMath, chefGPMedia, chefGPNet, chefGPPgp, chefGPText];

/** Near-duplicates from overlapping source catalogues: hidden id → the richer tool that covers it. */
export const MERGED: Record<string, string> = {
  "text.convert-document": "text.pandoc-convert",
  "csvto-json": "data.csv-to-json",
  "jsonto-csv": "data.json-to-csv",
  "standard-deviation--cyberchef": "standard-deviation--jellykit",
  "convert-to-natoalphabet": "text-to-nato-alphabet",
  "wifi-qr": "wifi-qr-code-generator",
  "util.qr": "export-qr-as-pdf-svg",
  "media.info": "media.mediainfo",
  "design.color": "colour",
  "meta-tag-generator": "meta",
  "data.json-format": "jsonbeautify",
  "text.count": "wc",
  "jwt-parser": "dev.jwt-decode",
  "image.watermark": "watermark",
  "pdf.info-json": "pdf.info",
  "files.stat-json": "files.stat",
  "files.list-json": "files.list",
};

/** Every tool, by id. */
export const ALL = groups.flat().filter((t) => !(t.id in MERGED));
export const TOOLS = new Map<string, Tool>(ALL.map((t) => [t.id, t]));
