// India (ADR 0077, IN1): a UPI pay link, a WhatsApp message link and a CSV of a list, as pure builders and as app functions.
// Utopia moves no money and sends no message: the link opens the person's own UPI app or WhatsApp with everything filled in, and they press the button there.
import type { A2uiFunction } from "@utopia/a2ui";
import { toCsv } from "./csvText";

const s = (v: unknown) => (v == null ? "" : String(v)).trim();
/** upi://pay?pa=shop@upi&pn=Name&am=250&cu=INR&tn=Note, or "" when the UPI id is not one (name@bank). The amount is left out when it is not above 0 (the payer types it). */
export function upiLink(pa: unknown, am?: unknown, pn?: unknown, tn?: unknown): string {
  const id = s(pa);
  if (!/^[\w.-]{2,}@[A-Za-z][\w.-]*$/.test(id)) return "";
  const n = Number(am), q = [["pn", s(pn)], ["am", n > 0 ? String(Math.round(n * 100) / 100) : ""], ["cu", "INR"], ["tn", s(tn)]].filter(([, v]) => v);
  return `upi://pay?pa=${id}${q.map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join("")}`;
}
/** https://wa.me/919810000001?text=...: a chat with the number, the message typed in (not sent). A 10-digit number not written with its country code (+ or 00) gets 91. With no number (""), WhatsApp asks who to send it to. "" when the number is not a phone number. */
export function waLink(phone: unknown, text?: unknown, cc = "91"): string {
  const abroad = /^(\+|00)/.test(s(phone).trim()), d = s(phone).replace(/\D/g, "").replace(/^0+/, ""), n = d.length === 10 && !abroad ? cc + d : d, msg = s(text) ? `?text=${encodeURIComponent(s(text))}` : "";
  return !s(phone) ? `https://wa.me/${msg}` : n.length < (abroad ? 8 : 11) || n.length > 15 ? "" : `https://wa.me/${n}${msg}`;
}
/** A list as CSV text: a header row of `labels` (else the keys), then one row per item. */
export const csvOf = (rows: unknown, keys: unknown, labels?: unknown): string => {
  const k = (Array.isArray(keys) ? keys : []).map(String), l = Array.isArray(labels) && labels.length === k.length ? labels : k;
  return toCsv([l, ...(Array.isArray(rows) ? rows : []).map((r) => k.map((x) => (r && typeof r === "object" ? (r as Record<string, unknown>)[x] : "")))]);
};

export const indiaFunctions: Record<string, A2uiFunction> = {
  /** A UPI pay link for a QR or a button: upiLink(pa: "shop@upi", am: 250, pn: "Shop", tn: "Khata"). */
  upiLink: { returnType: "string", run: ({ pa, am, pn, tn }) => upiLink(pa, am, pn, tn) },
  /** A WhatsApp message link: waLink(phone: "98100 00001", msg: "Namaste"). Nothing is sent until the person presses send. */
  waLink: { returnType: "string", run: ({ phone, msg, cc }) => waLink(phone, msg, cc ? s(cc) : undefined) },
  /** A list as CSV text: csv(list: /sales, keys: ["item", "amount"], labels: ["Item", "Amount"]). */
  csv: { returnType: "string", run: ({ list, keys, labels }) => csvOf(list, keys, labels) },
};
