// ADR 0066: `storage` keeps its old exports (key-values, mirror, save banner) and adds the Adapter backends.
export * from "./kv";
export { filesAdapter, memoryFs, type Fs } from "./files";
export { sqliteAdapter, type Db } from "./sqlite";
export { tinybaseAdapter } from "./tinybase";
export { mixedAdapter, place } from "./mixed";
export { crossApp, type Allowed } from "./cross";
export { remoteAdapter, serveAdapter, httpTransport, type Req, type Res, type Transport } from "./remote";
export { expoFs, type Expo } from "./expofs";
export { joinRows, type Joined, type JoinPage, type Rich } from "./relations";
