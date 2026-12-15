// Test models for the XR checks: a glb and a usdz of the same 30 cm tetrahedron (units: metres), and a check of a usdz against what AR Quick Look needs.

/** A minimal glb: one tetrahedron mesh with a base colour material, 0.3 m across. */
export function makeGlb(): Buffer {
  const pos = new Float32Array([0, 0, 0, 0.3, 0, 0, 0, 0.3, 0, 0, 0, 0.3]), idx = new Uint16Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
  const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]);
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.3, 0.2, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [0, 0, 0], max: [0.3, 0.3, 0.3] }, { bufferView: 1, componentType: 5123, count: 12, type: "SCALAR" }],
  }));
  const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const j = pad(json, 0x20), bn = pad(bin, 0), head = Buffer.alloc(12);
  const chunk = (len: number, type: number) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.writeUInt32LE(type, 4); return h; };
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + bn.length, 8);
  return Buffer.concat([head, chunk(j.length, 0x4e4f534a), j, chunk(bn.length, 0x004e4942), bn]);
}
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const USDA = `#usda 1.0
(
    defaultPrim = "Tetra"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Tetra"
{
    def Mesh "Mesh"
    {
        int[] faceVertexCounts = [3, 3, 3, 3]
        int[] faceVertexIndices = [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]
        point3f[] points = [(0, 0, 0), (0.3, 0, 0), (0, 0.3, 0), (0, 0, 0.3)]
        rel material:binding = </Tetra/Looks/Red>
    }
    def Scope "Looks"
    {
        def Material "Red"
        {
            token outputs:surface.connect = </Tetra/Looks/Red/Shader.outputs:surface>
            def Shader "Shader"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (0.9, 0.3, 0.2)
                float inputs:roughness = 0.6
                token outputs:surface
            }
        }
    }
}
`;
/** A usdz as AR Quick Look wants it: a zip with the entry stored (not compressed) and its data starting on a 64-byte boundary. */
export function makeUsdz(): Buffer {
  const name = Buffer.from("model.usda"), data = Buffer.from(USDA), head = Buffer.alloc(30);
  const extra = ((64 - ((30 + name.length + 4) % 64)) % 64) + 4; // a 4-byte extra-field header, then zeros up to the boundary
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc(data), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26); head.writeUInt16LE(extra, 28);
  const ex = Buffer.alloc(extra);
  ex.writeUInt16LE(0x1986, 0); ex.writeUInt16LE(extra - 4, 2);
  const local = Buffer.concat([head, name, ex, data]);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt32LE(crc(data), 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, cd, name, end]);
}
/** What is wrong with a usdz for AR Quick Look (empty: nothing): the first entry is a .usda or .usdc, stored, its data 64-byte aligned; a usda says metres, Y up and has a material. */
export function usdzProblems(b: Buffer): string[] {
  if (b.length < 30 || b.readUInt32LE(0) !== 0x04034b50) return ["not a zip"];
  const method = b.readUInt16LE(8), size = b.readUInt32LE(18), n = b.readUInt16LE(26), x = b.readUInt16LE(28), name = b.subarray(30, 30 + n).toString(), at = 30 + n + x, out: string[] = [];
  if (!/\.(usda|usdc)$/i.test(name)) out.push(`first entry is ${name}, not .usda or .usdc`);
  if (method !== 0) out.push("first entry is compressed");
  if (at % 64) out.push(`data starts at byte ${at}, not on a 64-byte boundary`);
  const text = b.subarray(at, at + size).toString();
  if (/\.usda$/i.test(name) && (!text.startsWith("#usda 1.0") || !/metersPerUnit\s*=\s*1\b/.test(text) || !/upAxis\s*=\s*"Y"/.test(text) || !/UsdPreviewSurface/.test(text))) out.push("the usda lacks its header, metersPerUnit = 1, upAxis Y or a material");
  return out;
}
