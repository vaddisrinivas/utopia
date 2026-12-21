// The part of a share link that carries the app: `#z<deflated JSON>` (the app's spec 2 file, or `{pkg, data}`). Pure, so the web gallery's script and generator use it too (device.ts adds the origin).
import { deflateSync, strToU8 } from "fflate";
import { b64 } from "@utopia/blocks/base64";
import { v1to2 } from "@utopia/spec/src/v1to2";

export const openHash = (file: object, data?: object) => { const pkg = v1to2(file as never); return `#z${b64(deflateSync(strToU8(JSON.stringify(data ? { pkg, data } : pkg)), { level: 9 }), true)}`; };
