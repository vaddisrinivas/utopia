# ADR 0107: Embed frames load from their own document, not `srcdoc`, so the app's page policy never applies inside them

- Status: Accepted
- Accepted by: owner (chat, 2026-12-20)
- Date: 2026-12-20
- Related: ADR 0002 (apps are data), ADR 0059 (core is frozen: `packages/core/kit.tsx` needs an allow entry)
- Evidence: utopia-next master 73deaf27f; deployed PWA https://apps.thetechcruise.com (built 2026-12-19 23:47 CST); the Vishnu Sahasranamam app's shloka Embed. Labels: **verified** = read in source or seen in a browser this session; **inference** = not tested.

## Context

**What happens (verified).** On the deployed site an `Embed` with `html` renders as an empty box. The browser console says: "Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client'". The same app works on the Expo dev server, which sets no policy.

**Why (verified in source).**
- `packages/core/kit.tsx:201` renders `<iframe srcDoc={doc} sandbox="allow-scripts">`.
- `packages/runtime/bridge.ts:24` builds `doc` as `<meta CSP><script>${CLIENT}</script>${html}`: the bridge client itself is an inline script.
- `scripts/pwa.mjs:19` puts the PWA's policy in a `<meta http-equiv="Content-Security-Policy">` in `index.html`: `script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client`, no `'unsafe-inline'`.
- A `srcdoc` document inherits its parent's policy container (CSP Level 3, HTML spec "initialize the document object"; inference from the spec, consistent with the console error). Policies stack: a document must satisfy every one. So the frame's own looser `<meta>` (bridge.ts:22, `script-src 'unsafe-inline' 'unsafe-eval'`) cannot widen the inherited one.
- Result: in every production build, no inline script runs inside any Embed, including the bridge client. `window.utopia` never exists, so `get`, `set`, `run` and `native` all fail. Every app that uses an Embed with a script is broken in production and fine in dev.

**Why it was not caught (verified).** The dev server has no policy (dev/prod parity gap, 12-factor X). `test/pwa.test.ts:33` asserts the policy string, but no test renders an Embed under it.

**Not Cloudflare (verified).** The response carries no `content-security-policy` header; the policy is in Utopia's own `index.html`. Cloudflare's injected Web Analytics beacon is blocked by the same policy, a separate and harmless error.

## Options

1. **Frame loads a document by URL (chosen).** Ship a static `embed.html` in the build. It has its own policy (allows inline script and `'unsafe-eval'` as `bridge.ts` intends, no network unless the app declares `hosts`), loads the bridge client as an external `'self'` script, and receives the app's `html` by `postMessage` and writes it into its own document. The iframe keeps `sandbox="allow-scripts"` with no `allow-same-origin`, so the frame is an opaque origin: it cannot read the app's storage, cookies or DOM. Because it is not `srcdoc`, it does not inherit the parent's policy. The parent's `frame-src 'self' https:` already allows it.
2. **Same, but from a separate sandbox origin** (e.g. `sandbox.<host>`). Stronger isolation (no shared origin even if the sandbox flag is dropped by mistake), the pattern used by VS Code webviews, Figma plugins and CodePen (inference). Needs a second host per deployment; defer until there is a reason beyond defence in depth.
3. **Hash the bridge client in the parent policy** (`'sha256-…'`). Fixes the bridge, but the app's own inline scripts stay blocked, which is the point of an Embed. Rejected as incomplete.
4. **Add `'unsafe-inline'` to the PWA policy** (or rewrite the `<meta>` at the edge, e.g. a Cloudflare Worker with HTMLRewriter). Works today, but removes inline-script protection from the whole app, where connector keys and accounts live, and an edge rewrite drifts from the build. Rejected; acceptable only as a short demo hack, removed after.
5. **Do nothing; tell apps not to script Embeds.** Makes the bridge (`utopia.get/set`) useless in production. Rejected.

## Decision

Option 1. The build emits `embed.html` (+ `embed.js`, the bridge client) from `packages/runtime/bridge.ts` by script — one source, no hand copy. `kit.tsx` points the iframe at it and sends `{html, height?}` once the frame says it is ready. The frame's own policy becomes the documented contract for what an Embed may do, and widening it for an app's declared `hosts` (`media-src`, `font-src`) is a later, separate change.

## Consequences

- **Compatibility:** kept. The app file format, the bridge API and the `Embed` props do not change; apps that work in dev start working in production.
- **Tests (must land with it):** an end-to-end test that builds the PWA, serves it with its real `index.html` policy, renders an Embed whose script calls `utopia.get`, and asserts the value appears. Run the same test against the dev server so the two cannot drift again.
- **Dev/prod parity:** the dev server should serve the same policy as the PWA, so policy breaks show up while building, not after deploying.
- **Cost:** one static file pair, a `postMessage` handshake, one e2e test (estimate ~60–100 LOC, not measured). Needs a core-allow entry (core frozen, ADR 0059).
- **Rollback:** point `kit.tsx` back at `srcDoc`; nothing stored changes.
- **Until it lands:** apps keep Embeds script-free (content baked into the `html`, fixed or computed `height`), as the Vishnu Sahasranamam package does.
