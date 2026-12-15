// Which building blocks a request needs, and their exact prop contracts for the assistant (ADR 0023, 0025). The text is each block's own skill section
// (packages/capabilities/<name>/skill.md, generated into the developer skill), so nothing here is copied by hand: a new block's `when` and skill.md are all it takes.
import { MANIFESTS } from "../capabilities/registry.gen";
import type { Capability } from "../capabilities/types";
import { SKILLS } from "./skills.gen";

const developer = () => SKILLS.find((s) => s.layer === "developer")?.body ?? "";
/** The blocks a request is for: the words match a block's `when`, or the app being changed already uses one of its components. */
export const blocksFor = (request: string, base?: unknown): Capability[] => {
  const app = base ? JSON.stringify(base) : "";
  return MANIFESTS.filter((m) => m.skill && ((m.when && new RegExp(m.when, "i").test(request)) || Object.keys(m.components).some((c) => app.includes(`"component":"${c}"`))));
};
/** A block's section of the developer skill: the `## ` heading that names one of its components, down to the next. */
const sectionOf = (m: Capability) => new RegExp(`^## [^\\n]*\\b(${Object.keys(m.components).join("|")})\\b[^\\n]*\\n[\\s\\S]*?(?=\\n## |$)`, "m").exec(developer())?.[0] ?? "";

/** The sections to send with a request for 3D, AR, games and 3D charts; "" for any other app. */
export const guideFor = (request: string, base?: unknown): string => {
  const parts = blocksFor(request, base).map(sectionOf).filter(Boolean);
  return parts.length ? `Building-block guide (exact props; utopia-check enforces every line, so follow it, and make games original designs, never copies of existing games):\n${parts.join("\n\n")}` : "";
};
