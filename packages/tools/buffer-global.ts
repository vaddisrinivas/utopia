// Some libraries the tools use (codepage via CyberChef's text encodings, CyberChef's SM2, jpeg-js) need Node's Buffer, and
// codepage checks for it when it loads. In a page (web, the phones' DOM host) install the `buffer` package's Buffer first.
import { Buffer } from "buffer";

(globalThis as { Buffer?: unknown }).Buffer ??= Buffer;
