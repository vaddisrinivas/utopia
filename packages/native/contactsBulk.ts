// Many contacts at once (natives contactsExport, contactsImport, contactsMerge), as vCard files (packages/runtime/formats). iPhone and iPad: the address book is read and added to. Android: read only, since
// Utopia doesn't ask for the right to change it, so an import gives the file to open in Contacts. Web: files only. Nothing in the address book is ever changed or deleted.
import { UserError } from "@utopia/util/say";
import { pad2 } from "@utopia/util/date";
import { isIOS, isWeb } from "@utopia/util/platform";
import type * as Contacts from "expo-contacts/legacy";
import type { Call } from "./registry";
import { openable } from "./deviceModule";

export type Card = { title: string; phone: string[]; email: string[]; url: string[]; org?: string; role?: string; notes?: string; birthday?: string; address?: string };
const texts = (v: unknown) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map((x) => String(x).trim()).filter(Boolean), one = (v: unknown) => texts(v)[0];
/** A row of the vCard format as a card; one without a name takes its mail, number or company. */
export const cardOf = (r: Record<string, unknown>): Card => {
  const c = { phone: texts(r.phone).map((p) => p.replace(/^tel:/i, "")), email: texts(r.email), url: texts(r.url), org: one(r.org), role: one(r.role), notes: one(r.notes), birthday: one(r.birthday), address: one(r.address) };
  return { title: one(r.title) ?? c.email[0] ?? c.phone[0] ?? c.org ?? "", ...c };
};
const ofBook = (r: Contacts.ExistingContact): Card => cardOf({
  title: r.name || [r.firstName, r.lastName].filter(Boolean).join(" "), org: r.company, role: r.jobTitle, notes: r.note, phone: r.phoneNumbers?.map((p) => p.number ?? ""), email: r.emails?.map((e) => e.email ?? ""), url: r.urlAddresses?.map((u) => u.url ?? ""),
  birthday: r.birthday && `${r.birthday.year ?? "-"}-${pad2(r.birthday.month + 1)}-${pad2(r.birthday.day)}`, // months count from 0; no year is "--05-17"
  address: r.addresses?.[0] && [r.addresses[0].street, r.addresses[0].city, r.addresses[0].region, r.addresses[0].postalCode, r.addresses[0].country].filter(Boolean).join(", "),
});
const forBook = (c: Card) => {
  const cut = c.title.lastIndexOf(" "), b = /^(\d{4}|-)-?(\d{2})-?(\d{2})/.exec(c.birthday ?? "");
  return { contactType: "person", name: c.title, firstName: cut > 0 ? c.title.slice(0, cut) : c.title, ...(cut > 0 && { lastName: c.title.slice(cut + 1) }), company: c.org, jobTitle: c.role, phoneNumbers: c.phone.map((number) => ({ label: "mobile", number })), emails: c.email.map((email) => ({ label: "home", email })),
    urlAddresses: c.url.map((url) => ({ label: "homepage", url })), ...(c.address && { addresses: [{ label: "home", street: c.address }] }), ...(b && { birthday: { ...(b[1] !== "-" && { year: Number(b[1]) }), month: Number(b[2]) - 1, day: Number(b[3]) } }) };
};

const digits = (p: string) => p.replace(/\D/g, "").slice(-9); // +44 20… and 020… end the same
/** What says two cards are one person: the same mail, the same number, or the same first and last name. */
export const keysOf = (c: Card): string[] => [...c.email.map((e) => `e:${e.toLowerCase()}`), ...c.phone.map(digits).filter((d) => d.length >= 7).map((d) => `p:${d}`), ...(/\S\s+\S/.test(c.title) ? [`n:${c.title.toLowerCase().replace(/\s+/g, " ")}`] : [])];
const uniq = (l: string[], by: (s: string) => string) => l.filter((x, i) => l.findIndex((y) => by(y) === by(x)) === i);
/** Two cards of one person as one: every number, mail, link and note stays; for the rest the first card's word wins, the longer name too. */
const join = (a: Card, b: Card): Card => ({
  ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)), title: b.title.length > a.title.length ? b.title : a.title,
  phone: uniq([...a.phone, ...b.phone], (p) => digits(p) || p), email: uniq([...a.email, ...b.email], (e) => e.toLowerCase()), url: uniq([...a.url, ...b.url], (u) => u), notes: uniq([a.notes, b.notes].filter((x) => x !== undefined), (x) => x).join("\n") || undefined,
});
/** The same person found more than once, joined (A shares a mail with B and B a number with C: one card). `merged` says which went into which. */
export function mergeCards(cards: Card[]): { cards: Card[]; merged: { into: string; from: string[] }[] } {
  const up = cards.map((_, i) => i), root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i]))), seen = new Map<string, number>(), groups = new Map<number, Card[]>();
  cards.forEach((c, i) => keysOf(c).forEach((k) => { const j = seen.get(k); if (j === undefined) seen.set(k, i); else { const [x, y] = [root(i), root(j)]; up[Math.max(x, y)] = Math.min(x, y); } }));
  cards.forEach((c, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), c]));
  const all = [...groups.values()].map((g) => ({ g, card: g.reduce(join) }));
  return { cards: all.map((x) => x.card), merged: all.filter((x) => x.g.length > 1).map((x) => ({ into: x.card.title, from: x.g.map((c) => c.title) })) };
}

const formats = () => import("@utopia/runtime/formats/formats");
const toVcard = async (cards: Card[]) => (cards.length ? (await formats()).writeFile("vcard", cards) : "");
async function given(a: Record<string, unknown>): Promise<Card[] | null> {
  const text = a.vcard ? String(a.vcard) : a.uri ? await (await fetchOf(await openable(String(a.uri)))).text() : null;
  if (text === null) return null;
  const cards = (await formats()).readFile("vcard", text).map(cardOf).filter((c) => c.title);
  if (!cards.length) throw new UserError("That file has no contacts in it");
  return cards;
}
const fetchOf = async (uri: string) => { if (/^https?:/.test(uri)) throw new UserError("That is a web address: save the file on this device first"); return (await import("@utopia/net/fetch")).netFetch("shell")(uri); };
async function book() {
  if (isWeb()) throw new UserError("A browser has no address book: use a vCard file");
  const B = await import("expo-contacts/legacy");
  if (!(await B.requestPermissionsAsync()).granted) throw new UserError("Contacts are turned off for Utopia in Settings");
  const F = B.Fields, fields = [F.PhoneNumbers, F.Emails, F.Company, F.JobTitle, F.UrlAddresses, F.Birthday, F.Addresses, ...(isIOS() ? [] : [F.Note])]; // Apple gives notes only to apps it approved for them
  return { B, cards: (await B.getContactsAsync({ fields })).data.map(ofBook).filter((c) => c.title) };
}

export const ops = {
  /** The address book, or those whose name has `query`, as one vCard file → {vcard, count}. */
  contactsExport: async ({ a }: Call) => {
    const q = String(a.query ?? "").toLowerCase(), cards = (await book()).cards.filter((c) => c.title.toLowerCase().includes(q));
    return { vcard: await toVcard(cards), count: cards.length };
  },
  /** Adds a vCard file's contacts (`vcard` or `uri`), except those already in the book, unless `duplicates: true` → {added, skipped, joined, written, vcard}; `written` false: open `vcard` in the contacts app. */
  contactsImport: async ({ a }: Call) => {
    const cards = await given(a);
    if (!cards) throw new UserError("Choose a file first");
    const b = isWeb() ? null : await book(), had = new Set(a.duplicates === true ? [] : b?.cards.flatMap(keysOf)), fresh = cards.filter((c) => !keysOf(c).some((k) => had.has(k))), m = a.duplicates === true ? { cards: fresh } : mergeCards(fresh);
    const said = { skipped: cards.length - fresh.length, joined: fresh.length - m.cards.length, vcard: await toVcard(m.cards) };
    if (!b || !isIOS()) return { added: 0, written: false, ...said };
    let added = 0;
    try { for (const c of m.cards) { await b.B.addContactAsync(forBook(c) as never); added++; } } catch (e) {
      throw added ? new UserError("Only {added} of {all} contacts were added: {why}", { added, all: m.cards.length, why: (e as Error).message }) : e; // importing again skips the ones that are in
    }
    return { added, written: true, ...said };
  },
  /** The same person joined once, from a vCard file or else the address book, as a new file → {vcard, count, merged: [{into, from}]}. */
  contactsMerge: async ({ a }: Call) => {
    const m = mergeCards((await given(a)) ?? (await book()).cards);
    return { vcard: await toVcard(m.cards), count: m.cards.length, merged: m.merged };
  },
};
