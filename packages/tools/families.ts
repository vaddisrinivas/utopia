// The tool families: each is one signed bundle (scripts/build-tools.mts) a device fetches the first time one of its tools runs.
// A family lists its group files (each exports `tools: Tool[]`); index.ts imports the same files (test/tools.test.ts checks it).
export const FAMILIES: Record<string, string[]> = {
  text: ["text", "text-business"],
  data: ["dataCsv", "dataJson", "dataMarkup", "dataDb"],
  "chef-q-z": ["chef-q-z", "chef-q-z-encode", "chef-q-z-cipher", "chef-q-z-hash", "chef-q-z-data", "chef-q-z-media"],
  image: ["image", "image-design"],
  pdf: ["pdf"],
  "chef-a-f": ["chef-a-f-css", "chef-a-f-data", "chef-a-f-enigma", "chef-a-f-dev", "chef-a-f-files", "chef-a-f-crypto", "chef-a-f-text", "chef-a-f-fuzzy", "chef-a-f-disasm"],
  "files-media": ["files-media"],
  devutil: ["devutil-calc", "devutil-codes", "devutil-color", "devutil-crypto", "devutil-design", "devutil-dev", "devutil-encode", "devutil-font", "devutil-media", "devutil-pki", "devutil-scan", "devutil-svg", "devutil-text", "devutil-time"],
  "chef-g-p": ["chef-g-p-asn1", "chef-g-p-cipher", "chef-g-p-gost", "chef-g-p-hash", "chef-g-p-js", "chef-g-p-json", "chef-g-p-math", "chef-g-p-media", "chef-g-p-net", "chef-g-p-pgp", "chef-g-p-text"],
};
