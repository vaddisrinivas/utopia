# ADR 0077: YAML is the default app format, with a short form; build apps cheaply from a phone

- Status: Accepted (owner, 2026-12-15: "instead of json lets make yaml the default"; "think of india and indians … there should be an easier, cheaper better way to build utopia apps")
- Date: 2026-12-15

## Context

App files are huge: Money is 17,081 lines of JSON, Food 16,204, Notes 10,576. Nobody can write or read that by hand, least of all on a phone. YAML is already read everywhere a file arrives (`fromAny`, `.utopia.yaml`, the `yaml` package), but every file is written and shared as JSON.

## Decision

1. **YAML is the default** for app files people see, write, share and commit: `.utopia.yaml`, comments allowed. JSON stays accepted everywhere and is what the runtime holds internally; the contract (JSON Schema) is unchanged, since YAML is the same data.
2. **Short form**: an app can be written as its lists, fields, views and a few actions (~50 lines); `expand()` fills every default (screens, forms, empty states, search, undo, export, labels, accessibility, dark mode) into the full app. The long form overrides any part. Templates (Workspace/Notes) are short form.
3. **Phone-first, cheap building**: make or change an app by speaking or typing in any of Utopia's languages, from a photo of a paper register or form, or from a pasted chat; works on a 2 GB phone and on slow data; the build runs on a small model or on-device where possible; the result is shared as a link or QR (e.g. over WhatsApp).
4. **Defaults over repetition**: anything most apps repeat (styles, number/date/currency formats incl. lakh/crore and Indian calendars, icons by name, labels from field names) lives once in the defaults, not in each app.

5. **Seed rows are demo data, not user data** (owner, 2026-12-15): rows from `seed` are tagged as demo, load only for a demo (or when the person asks to try one), and are never mixed silently into real data. The demo is one system feature that plays over any app (its demo track over the real app). At the end of a demo — or when the person skips it — Utopia asks "Keep the sample data or start fresh?"; "start fresh" deletes only demo-tagged rows, never anything the person added. A first run with no data shows the empty state with "Show me a demo".

## Why

The person building is often on a budget phone, in their own language, with no laptop. Short YAML they can read, and a builder they can talk to, make a Utopia app minutes and paise, not days and rupees.

## Consequences

- Lane DX2: short form + `expand()`, YAML writer as default (save/share/export/commit), `utopia-check` and the LSP on YAML, converter for the existing apps (re-runnable; JSON kept until F1 passes).
- Lane IN1: voice/photo/chat → app in Indic languages, local starter templates, WhatsApp/QR share, 2 GB / slow-data budgets.

## Built (lane IN1)

- Short form grows four small, generic keys; every app below is short YAML in `templates/short/` (at most 80 lines each), levels 3–4 underneath (Dashboard, List, EditorPage; alerts are Automations).
  - `calc` on a field: a formula over the other fields (`round(qty * rate, 2)`, `if(inter, 0, …)`), worked out when the row is saved and shown live under the form (`packages/blocks/calc.ts`). GST is just formulas: CGST + SGST within the state, IGST across.
  - `links` on a list: buttons on an open row built from `{field}` / `{field|inr}` templates: `upi` (a `upi://pay` link and a QR), `wa` (a `wa.me` link with the text typed in), `pdf`, `share`. Utopia only opens the link; the person's own UPI app or WhatsApp does the rest and Utopia never moves money or sends a message (`packages/blocks/india.ts`, app functions `upiLink`, `waLink`, `csv`).
  - `stats` (sum or count, with `where`) and `alerts` (a daily check that notifies when rows match, e.g. low stock) at the top of the file.
  - Export is a CSV file (`shareFile`), no longer a text list.
- Apps: kirana-khata, shop-orders, shop-stock (low-stock alert), staff-salary, gst-invoice (GSTIN, HSN, CGST/SGST/IGST, PDF, UPI link + QR), society-maintenance, society-desk. Seed rows are demo data, with ids so tapping one opens it.
- Sharing: the app menu has Share link, Share on WhatsApp (`library.whatsapp`, a numberless `wa.me` link) and QR code.
- Budget (test/india.test.tsx): expanded app ≤ 64 KB (≤ 8 KB gzipped), share link ≤ 12 KB, first screen ≤ 90 components and ≤ 600 elements.
