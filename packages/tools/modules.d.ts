declare module "qrcode/lib/core/qrcode" {
  export function create(data: string | { data: string | Uint8Array; mode: "byte" | "alphanumeric" | "numeric" }[], o?: { errorCorrectionLevel?: string; maskPattern?: number; version?: number }): { modules: { size: number; data: Uint8Array } };
}
declare module "cyberchef/src/*" { const m: any; export default m; } // eslint-disable-line @typescript-eslint/no-explicit-any
declare module "sm-crypto/src/sm3/index.js" { export default function sm3(input: string | number[]): string; }
