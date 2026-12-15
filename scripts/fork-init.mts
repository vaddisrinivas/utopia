// Make this fork your own app: npm run fork:init  (docs/guide/fork.md)
// Asks who the app is and what it ships with, writes brand.json, then prints what to set up outside the repo: OAuth redirect
// addresses, Google's client ids, GitHub Pages and the release secrets. Run it again any time; it starts from the current file.
// Without a terminal, or with --yes, it takes the flags given (--name=… --id=… --scheme=… --domain=… --repo=… --solo=… --hide=create,chat)
// and keeps the rest.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
// @ts-expect-error -- tsx runs this; the import names the .ts file like the other scripts
import { brandErrors, HIDEABLE, schemaUrlOf, type Brand } from "../src/brandErrors.ts";

const FILE = "brand.json";
const old = JSON.parse(readFileSync(FILE, "utf8")) as Brand & { $comment?: string };
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--") && a.includes("=")).map((a) => a.slice(2).split(/=(.*)/s).slice(0, 2)));
const batch = process.argv.includes("--yes") || !process.stdin.isTTY;
const rl = batch ? null : createInterface({ input: process.stdin, output: process.stdout });

const remote = (() => {
  try {
    return /github\.com[:/]([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(execSync("git remote get-url origin", { encoding: "utf8" }).trim())?.[1] ?? "";
  } catch {
    return "";
  }
})();
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app";

async function ask(key: string, question: string, fallback: string, help = ""): Promise<string> {
  if (key in flags) return flags[key].trim() === "-" ? "" : flags[key].trim();
  if (!rl) return fallback;
  if (help) console.log(`  ${help}`);
  const a = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ""}: `)).trim();
  return a === "-" ? "" : a || fallback; // "-" clears a value
}

console.log("Make this fork your own app. Enter keeps the value in brackets; - clears it.\n");
const name = await ask("name", "App name", old.name);
const repo = await ask("repo", "GitHub repo (owner/name)", remote && remote !== old.repo ? remote : old.repo);
const owner = repo.split("/")[0]?.toLowerCase() ?? "you";
const idGuess = old.name === name && old.repo === repo ? old.id : `io.github.${owner.replace(/[^a-z0-9]/g, "")}.${slugOf(name).replace(/-/g, "")}`;
const id = await ask("id", "App id for iOS and Android (reverse-DNS, can't change after a store release)", idGuess);
const macId = await ask("macId", "Mac app id", old.id === id ? old.macId : `${id}.mac`);
const scheme = await ask("scheme", "Link scheme (links look like <scheme>://run/…)", old.id === id ? old.scheme : slugOf(name).replace(/-/g, ""));
const domain = await ask("domain", "Custom web domain", old.repo === repo ? old.domain : "", `blank: the web app lives at https://${owner}.github.io/${repo.split("/")[1] ?? ""}/`);
const gWeb = await ask("googleWeb", "Google OAuth client id, web", old.google.web, "for one-tap Google Drive; blank: people paste their own (docs/guide/fork.md#google-drive)");
const gIos = await ask("googleIos", "Google OAuth client id, iOS", old.google.ios);
const gAndroid = await ask("googleAndroid", "Google OAuth client id, Android", old.google.android);
const push = await ask("pushProjectId", "Expo project id for push", old.pushProjectId, "blank: push from outside stays off");

console.log("\nWhat it ships with (blank keeps Utopia's defaults):");
const n = old.bundle ?? {};
const list = (s: string) => s.split(/[\s,]+/).filter(Boolean);
const starters = await ask("starters", "Starter apps on the home screen (app ids from apps/)", n.starters?.join(",") ?? "", "e.g. notes,habits,food");
const solo = await ask("solo", "Ship as one app (an app id: your fork IS that app)", n.solo ?? "");
const lock = solo ? "" : await ask("lock", "Kiosk: lock to one app (an app id)", n.lock ?? "");
const hide = await ask("hide", `Leave out (${HIDEABLE.join(", ")})`, n.hide?.join(",") ?? "");
const aiUrl = await ask("aiUrl", "Default AI server (an OpenAI-style address, no key)", n.ai?.url ?? "", "e.g. your Ollama, LiteLLM or company gateway");
const aiModel = aiUrl ? await ask("aiModel", "Its model", n.ai?.model ?? "") : "";
const relay = await ask("relay", "Default sync relay", n.relay ?? "");
rl?.close();

const bundle = Object.fromEntries(
  Object.entries({ starters: starters ? list(starters) : undefined, solo: solo || undefined, lock: lock || undefined, hide: hide ? list(hide) : undefined, ai: aiUrl ? { url: aiUrl, ...(aiModel && { model: aiModel }) } : undefined, relay: relay || undefined }).filter(([, v]) => v !== undefined),
);
const brand: Brand & { $comment?: string } = {
  $comment: old.$comment,
  name,
  slug: slugOf(name),
  id,
  macId,
  scheme,
  domain,
  repo,
  sources: old.sources,
  google: { web: gWeb, ios: gIos, android: gAndroid },
  connectors: old.connectors,
  pushProjectId: push,
  ...(Object.keys(bundle).length && { bundle }),
};
const apps = new Set(execSync("ls apps", { encoding: "utf8" }).split("\n").map((f) => f.replace(/\.utopia\.json$/, "")));
const missing = [...(brand.bundle?.starters ?? []), brand.bundle?.solo, brand.bundle?.lock].filter((x): x is string => !!x && !apps.has(x));
const bad = [...brandErrors(brand), ...missing.map((x) => `bundle: no app "${x}" in apps/`)];
if (bad.length) {
  console.error(`\nNot saved, ${FILE} would be wrong:\n- ${bad.join("\n- ")}`);
  process.exit(1);
}
writeFileSync(FILE, `${JSON.stringify(brand, null, 2)}\n`);
const [was, now] = [old, brand].map((b) => schemaUrlOf("2", b)); // each app's `$schema` names this site's schema
if (was !== now) for (const d of ["apps", "apps/system"]) for (const f of readdirSync(d).filter((x) => x.endsWith(".utopia.json"))) writeFileSync(`${d}/${f}`, readFileSync(`${d}/${f}`, "utf8").replace(`"${was}"`, `"${now}"`));

const site = domain ? `https://${domain}` : `https://${owner}.github.io/${repo.split("/")[1]}`;
console.log(`
Saved ${FILE}. Next, outside the repo:

1. GitHub › Settings › Pages: Source "GitHub Actions".${domain ? ` Custom domain ${domain}; at your DNS, a CNAME from ${domain} to ${owner}.github.io.` : ""}
2. Sign-in redirect addresses to register with each service you connect (Google, Dropbox, …):
     web    ${site}/oauth
     phones ${scheme}://oauth
3. Google Drive (one tap, optional): Google Cloud › APIs & Services › Credentials, three OAuth clients:
     Web: JavaScript origin ${new URL(site).origin}
     iOS: bundle id ${id}
     Android: package ${id} and your signing key's SHA-1
   Paste their client ids here (npm run fork:init again).
4. Releases: push a tag like v1.0.0 and .github/workflows/release.yml builds the web app, the APK and the Mac app. Optional secrets
   (Settings › Secrets › Actions): ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.
5. Check nothing in the code still names someone else's app: npm run brand:check
`);
