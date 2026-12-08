// js-yaml comes with eslint and expo's CLI (no @types package here); scripts/drime-client.mts needs only this.
declare module "js-yaml" {
  export function load(text: string): unknown;
}
