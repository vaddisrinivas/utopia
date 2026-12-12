# What Utopia owns vs uses

Back to the [contributor guide](index.md). Moved from the README. The reasoning is in [ADR 0009](../decisions/0009-libraries-over-handwritten-code.md).


| Utopia owns | Utopia uses |
| --- | --- |
| The shell: home, app screen, settings, consent | Expo and React Native |
| The runtime and the app format (`package.ts`) | A2UI v1.0 protocol (vendored schemas) |
| The app check and the permission gate (`check()`, `gate()`) | |
| The workflow runner (`flows.ts`) | |
| A2UI presenters: the catalog and the kit | |
| Native glue: `device.ts`, `packages/native/`, the Mac shell and its ops | `expo-widgets`, `expo-secure-store` and other Expo modules |
| Sync: what travels, edit-time stamps, sealing, transports, conflict notes | TinyBase (the CRDT merge); `@noble/*` (AES-GCM, hashes, curves) |
| Sign-in: the connector format, token refresh, consent | `expo-auth-session` (PKCE, the code trade) |
| MCP: connector ops, the tools Utopia offers, the bearer gate | `@modelcontextprotocol/sdk` (client and server) |
| Tools: the glue that registers 1,115 tools and runs them off the UI thread | CyberChef, `@cantoo/pdf-lib`, `openpgp` (LGPL, separate file), `papaparse`, and more |
| Number and text formatting in the renderer | `@formatjs/intl-pluralrules` (plural rules) |

Libraries are checked for licences on every tools build (`scripts/tools-licences.mts` on the `tools` branch). Versions are in `package.json`.
