# Contributing

The best contribution is a good app that does something no app here does yet. Fixes to the shell, renderer and kit are welcome too. What we no longer take on: [five things we stop](docs/decisions/0187-five-things-we-stop.md).

Find your layer in the [docs map](docs/index.md): [developer](docs/developer/index.md) (apps), [contributor](docs/contributor/index.md) (code: [architecture](docs/contributor/architecture.md), [adding a component, op or tool](docs/contributor/adding.md), [testing](docs/contributor/testing.md)). Big changes: read the [decisions](docs/decisions/index.md) first and add one if you change one.

## Setup

```bash
npm install
npm run web      # the app in your browser
npm run check    # typecheck + every test, including the kept apps (ADR 0187)
```

## Add an app

An app is one file: `apps/<id>.utopia.json`. There are two ways to make one.

### 1. Write a spec and forge it (quickest for list and tracker apps)

Add one line to a file in `specs/` (use a `clones-*.jsonl` file to get kit components such as badges, rings, donut charts and calendars):

```json
{"id": "coin-pocket", "name": "Coin Pocket", "icon": "🪙", "color": "#2e9e6b", "desc": "Track spending by category.", "item": "expense", "items": "expenses", "kind": "log",
 "fields": [{"key": "name", "label": "Expense", "type": "text"}, {"key": "date", "label": "Date", "type": "date"},
            {"key": "amount", "label": "Amount", "type": "number", "min": 0, "unit": "$"}, {"key": "cat", "label": "Category", "type": "choice", "options": ["Food", "Fun"]}],
 "seed": [{"name": "Lunch", "date": "2026-12-01", "amount": 14, "cat": "Food"}]}
```

Then run `npm run forge -- specs/your-file.jsonl`.

- Field types are `text`, `longtext`, `number`, `choice`, `bool` and `date`. Forge declares them in the app's `lists` and refuses seed rows that don't fit them (a date is a real `YYYY-MM-DD`). A field named `photo`, `place` or `contact` turns off the device feature of that name.
- `category` is one of `Home`, `Food`, `Money`, `Health`, `Fitness`, `Work`, `Study`, `Travel`, `Family`, `Hobbies`, `Social`, `Fun` or `Tools`. Left out, the app is listed under Other.
- `kind` is `list`, `counter`, `checklist` or `log`. Leave it out to have it inferred.
- Forge never overwrites an app that's already committed, so hand-tuned apps are safe.

### 2. Write the JSON by hand (for anything custom)

Start from the example in the [app file guide](docs/developer/app-file-guide.md) or from `apps/showcase.utopia.json`, which uses every kit component. An app is A2UI v1.0 messages plus a `utopia` block:

- `id`, `icon`, `color`
- `permissions`: what native features it may use
- `hosts`: the `https` hosts it may load content from
- `actions`: named lists of operations
- `computed`: values derived from data
- `shares` / `uses`: data it offers to, or reads from, other apps
- `lists`: each list's fields and their types (`text`, `longtext`, `number`, `choice`, `bool`, `date`, `image`, `url`)
- `category`: where Discover files it (one of the categories above)

### In front, or in the gallery

Discover puts the kept apps first and the slow tests walk only those; every other app is listed under "More apps, not tested". An app joins the kept ones when it is the best of a family that has none, or the first to use some part of Utopia: add its id and the reason to `packages/device/curated.json`. `npx tsx scripts/kept.mts` prints what only one app uses.

### Check it

```bash
npm run check-app -- apps/your-id.utopia.json   # errors, warnings, schema (new here? start at docs/guide/first-app.md)
npm test                          # validates and renders the kept apps
APPS=your-id npx vitest run test/apps.[0-9].test.tsx   # just yours
```

Then open it with `npm run web`, try it on a phone-sized window, and make sure an empty state and a full list both look right.

### What makes a good app

- One clear job, with useful seed data so it looks alive on first open.
- Ask only for the permissions it needs. Each one appears on the consent screen.
- No personal data in the seed: no real names, phone numbers, emails or places tied to a person. Use `example.com` addresses.

## Code changes

- Keep it small. Prefer a maintained library over hand-written code: most kit components are a few lines over a library.
- Native behavior is configured in `app.json` and config plugins. `ios/` and `android/` are generated and never edited by hand.
- Add or update a test in `test/` for behavior changes. `npm run e2e` runs the Playwright checks against a local web build.
- Never commit keys, tokens or `.utopia-key` (the publisher signing key).

## Review rules

Every change is checked against these before merge:

- **No data loss.** A change that can drop or overwrite data keeps every version until a person, or an AI they approve, resolves it, and shows conflicts as a friendly diff ([ADR 0022](docs/decisions/0022-no-data-loss.md)).
- **No security traded away.** A faster, smaller or easier change that weakens a protection is rejected ([ADR 0022](docs/decisions/0022-no-data-loss.md)).
- **The relay is never trusted.** Sync or storage changes answer encryption, authorisation, revocation and recovery together ([ADR 0020](docs/decisions/0020-relay-never-trusted.md)).
- **Apps stay data-only.** New capabilities are typed, permission-checked and never generated code ([ADR 0021](docs/decisions/0021-apps-stay-data-only.md)).

## Contributor License Agreement

By sending a contribution (code, apps, games, designs, words, docs or anything else) you agree that:

1. You wrote it, or have the right to give it under these terms, and it carries no one else's restrictions.
2. You grant Srinivas Vaddi a perpetual, worldwide, irrevocable, royalty-free license to use, change, sublicense and license it under any terms, including commercial licenses, and a matching patent license for any patent claims you can license that it reads on.
3. It is also available to others under this repository's [LICENSE](LICENSE) (PolyForm Noncommercial 1.0.0).
4. You get no payment and no right to use the Utopia name ([COMMERCIAL.md](COMMERCIAL.md)).

A pull request is your signature.
