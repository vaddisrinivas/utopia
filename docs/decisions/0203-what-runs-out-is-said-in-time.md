# ADR 0203: what runs out is said in time, and a change needs an installer only for native code

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0174 (signed updates), 0187 (what we stop), 0054 (Windows and Linux)

## Context
After 2.8.10 nobody should have to install Utopia again. Most of it already reaches people without that: signed updates carry all JavaScript to the phones, the Mac app fetches the signed web build, the catalog and the tools have signed lists of their own. Going through the code and the live site on 27 December 2026 showed what would still have forced an installer, or ended by itself with nobody told:

1. **The Mac app never got an update.** `scripts/release.sh` signed the phones' updates and no list for the Mac. Every deploy so far said "site.json left out", and `/site.json` answered 404. The Mac app opens its first start only with that list, so a new install stayed on "Getting Utopia ready". The CDN also adds a script to every `*.html` it serves, so a page could not match its signed hash.
2. **The phones' yearly certificate ends on 26 January 2028.** After that no phone takes an update, and a new install, which waits for one, can't open. ADR 0174 promised a warning from 90 days before; no code gave it.
3. **The check of the live site ran only by hand.**
4. **The tools had one address**, on a domain that is paid for until 29 July 2029.

## Decision
- `release.sh --web`, `--fast` and `--rollback` build the web app from the same commit with the commands of `pages.yml`, sign the Mac's list with the web key and look for it online. `--web` and `--fast` stop before the deploy when it can't be signed, and don't end as released when it, or a page it names, isn't online as signed: a deploy without a new list takes the old one away. A rollback only warns.
- `pages.yml` puts that list online only if GitHub built the very same files, as before, and then serves each listed page a second time as `<page>.<start of its hash>.bin`. The Mac app fetches pages under that name.
- The nightly run does the check of the live site (`scripts/live-check.sh`). It now also asks for both phone manifests, 90 days left on their certificate, and the Mac's list. When something is wrong the run fails and its summary says what. It may only read: it opens no issue. `synthetic.yml`, started by hand, still does. `update.mts` warns too, and `release.sh` prints it at the end.
- `release.sh --web` and `--fast` refuse when native code differs from the newest installers.
- `brand.json` names GitHub's own address of the site as a mirror for the tools and the catalog.
- [What can be changed without a release](../maintainer/without-a-release.md) lists the rest, with dates.

## Why
- The list is signed where the key is, from a build made there. Signing what the server sends would trust the server. A build on this Mac and GitHub's own had the same id on 26 December (`5cbbb6032d00`), so the comparison in `pages.yml` can pass.
- The `.bin` name is what the phones' updates already do for the same CDN. It needs no setting at Cloudflare.
- The nightly workflow already had a schedule. The rule that the other workflows run only on demand stays.

## Alternatives considered
- **Turning off Cloudflare's script rewriting:** the owner may still do it, but one setting turned on again would stop every Mac.
- **Letting a new install open without an update when none can be had:** refused by the owner on 24 December (ADR 0174, first start).
- **Giving phones the online catalog as a source:** they carry the whole catalog and get it with each update. A source would mark the shipped apps as somebody else's, and they would stop updating by themselves (`packages/device/shipped.ts`).
- **A second address for the phones' updates:** the address is in the native part and Expo's client takes one.
- **A GitHub issue from the nightly run:** the repository is public, and nobody asked for posts made by themselves.

## Consequences
- The Mac app ends the process of an update that hangs with a call of WebKit that is not public (`Bridge.replace`), so it could not go to the App Store as it is; Utopia is handed out as a DMG.
- A web release takes about three minutes longer.
- No Mac app that is out needs the old names: none passed its first start.
- GitHub stops schedules in a public repository after 60 days without a commit, and a red nightly run is easy to miss, so a date in the owner's calendar stays necessary.
- Seen only in tests until the first release with it: the deploy on GitHub and a new Mac install against the live site.
