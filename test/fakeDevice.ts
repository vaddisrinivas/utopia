import { gate, type UtopiaMeta } from "@utopia/runtime/package";

/** A phone stand-in: enforces declared permissions like the real host and returns realistic results. */
export function fakeDevice(perms: string[] = [], hosts: string[] = [], web: Record<string, unknown> = {}, connectors: unknown[] = []) {
  const calls: [string, unknown][] = [];
  const results: Record<string, unknown> = { pickImage: "data:image/jpeg;base64,/9j/AAAA", location: { lat: 47.6062, lng: -122.3321 }, steps: 4321,
    heading: 270, battery: 81, dictate: "two lattes and a croissant", record: "file:///docs/note.m4a", scan: "https://utopia.dev", unlock: true,
    pickContact: { name: "Ada Lovelace", phone: "+15550100", email: "ada@example.com" }, addEvent: true, pickFile: { name: "a.pdf", size: 1200, uri: "file:///docs/a.pdf" }, smsCode: "482913" };
  const native = async (kind: string, args: unknown) => {
    const no = gate({ permissions: perms, hosts, connectors, actions: { its: [{ native: kind }] } } as unknown as UtopiaMeta, kind, args); // the call comes from an action in the app's file, so what an action asks for by itself (paste) was asked
    if (no) throw new Error(no);
    calls.push([kind, args]);
    if (kind === "fetch") return web[String((args as { url?: string })?.url ?? args)] ?? {};
    return kind === "notify" ? (({ at, inSeconds }: { at?: string; inSeconds?: number }) => new Date(at ?? Date.now() + (inSeconds ?? 0) * 1e3).toISOString())(args as never) : results[kind];
  };
  return { calls, native };
}
