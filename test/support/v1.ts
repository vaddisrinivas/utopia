// Production check()/parsePackage() refuse spec 1. A test that builds an app in the runtime's own (v1) shape in memory says so by importing these:
// the same functions with the internal `v1` flag set, nothing else different. Tests about spec 1 itself pass `false` to the real ones.
import { check, parsePackage } from "../../packages/runtime/package";

export const checkV1 = (input: unknown, system = false) => check(input, system, true);
export const parseV1 = (input: unknown, system = false) => parsePackage(input, system, true);
