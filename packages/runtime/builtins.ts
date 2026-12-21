// Built-in connectors: none ship. packages/connectors re-exports this table; a leaf so importing it loads nothing else.
import type { Connector } from "./connector";

export const BUILT_INS: Record<string, Connector> = {};
