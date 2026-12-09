// js-yaml comes with eslint and expo's CLI (no @types package here); scripts/connector.mts and the tests need only this.
declare module "js-yaml" {
  export function load(text: string): unknown;
}
