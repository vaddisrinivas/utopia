# Decisions

Why Utopia is the way it is. Each record gives the context, the decision, why, what else was considered and what follows. Dates come from the commit history. A record is not rewritten when a decision changes: a new record supersedes it and the old one's status changes.

Most useful to [contributors](../contributor/index.md) and [maintainers](../maintainer/index.md); everyone is welcome.

| # | Decision | Status | Date |
| --- | --- | --- | --- |
| [0001](0001-a2ui-app-format.md) | A2UI v1.0 is the app format | Accepted | 2026-12-06 |
| [0002](0002-json-apps-not-code.md) | Apps are JSON data, never code | Accepted | 2026-12-06 |
| [0003](0003-local-first-no-server.md) | Local-first: no Utopia server | Accepted | 2026-12-06 |
| [0004](0004-tinybase-crdt-over-nostr.md) | TinyBase CRDT over a Nostr mailbox for sync | Accepted | 2026-12-11 |
| [0005](0005-end-to-end-encryption.md) | End-to-end encrypted sync and storage | Accepted | 2026-12-06 |
| [0006](0006-expo-single-codebase.md) | Expo and React Native: one codebase | Accepted | 2026-12-06 |
| [0007](0007-swift-mac-shell.md) | Mac app: a Swift WKWebView shell with one op registry | Accepted | 2026-12-06 |
| [0008](0008-npm-workspaces.md) | npm workspaces for the spec and the tools | Accepted | 2026-12-11 |
| [0009](0009-libraries-over-handwritten-code.md) | Libraries over handwritten code, and no feature deletions | Accepted | 2026-12-09 |
| [0010](0010-openpgp-lgpl-asset.md) | OpenPGP as a separate LGPL asset, and a licence gate | Accepted | 2026-12-11 |
| [0011](0011-mcp-sdk.md) | MCP on the official SDK, both ways | Accepted | 2026-12-11 |
| [0012](0012-expo-auth-session-oauth.md) | OAuth through expo-auth-session | Accepted | 2026-12-11 |
| [0013](0013-no-baked-oauth-client-ids.md) | No OAuth client ids baked into builds | Accepted | 2026-12-10 |
| [0014](0014-no-passkeys-by-default.md) | Web passkeys opt-in, off by default | Accepted | 2026-12-07 |
| [0015](0015-one-release-after-device-checks.md) | One release, after every device check passes | Accepted | 2026-12-07 |
| [0016](0016-apps-on-their-own-branch.md) | Apps live on their own branch | Accepted | 2026-12-06 |
| [0017](0017-tools-on-demand-own-branch.md) | Tools load on demand, and move to their own branch | Accepted | 2026-12-07 |
| [0018](0018-a2ui-web-core-engine.md) | Adopt @a2ui/web_core as the surface engine | Deferred | 2026-12-08 |
| [0019](0019-indic-languages.md) | Indian languages built in: Intl for numbers, a small library for typing | Accepted | 2026-12-11 |
| [0020](0020-relay-never-trusted.md) | The relay is never trusted | Accepted | 2026-12-12 |
| [0021](0021-apps-stay-data-only.md) | Apps stay data-only: capabilities through typed, gated interfaces | Accepted | 2026-12-12 |
| [0022](0022-no-data-loss.md) | No data loss, ever; security is never traded | Accepted | 2026-12-12 |
| [0023](0023-3d-ar-vr-games.md) | 3D, AR, VR and games as building blocks (game rules superseded by 0028) | Accepted | 2026-12-12 |
| [0024](0024-games-on-their-own-branch.md) | Games live on their own branch | Accepted | 2026-12-12 |
| [0025](0025-capability-manifests.md) | Building blocks are manifests, and apps say where they work | Accepted | 2026-12-12 |
| [0026](0026-sealed-web-games.md) | Real games run sealed, with a narrow bridge | Accepted | 2026-12-12 |
| [0027](0027-thirty-apps.md) | Thirty apps, curated (the number superseded by 0187) | Accepted | 2026-12-12 |
| [0028](0028-games-as-json-on-engines.md) | Games are JSON, played on a few shared engines | Accepted | 2026-12-12 |
| [0029](0029-app-settings-in-one-place.md) | Every app's settings in one place | Accepted | 2026-12-12 |
| [0030](0030-one-file-every-device.md) | One app file, a layout for every device | Accepted | 2026-12-12 |
| [0031](0031-tap-engine.md) | Tap, the engine for one-touch games | Accepted | 2026-12-12 |
| [0032](0032-play-together-live.md) | Play together live, device to device | Accepted | 2026-12-12 |
| [0033](0033-watch-companions.md) | Watch companions are controllers and heart-rate senders, through the phone | Accepted | 2026-12-12 |
| [0034](0034-tv.md) | TV: a remote drives everything, and the TV is the big screen | Accepted | 2026-12-12 |
| [0035](0035-car.md) | Utopia in cars: each platform's rules, one glance, one lock | Accepted | 2026-12-12 |
| [0036](0036-thin-shell.md) | A thin shell: every screen is an app, the shell only parses the spec and talks to the hardware | Accepted | 2026-12-12 |
| [0037](0037-spec-v2-standards.md) | Spec v2: small parts, each on the closest open standard | Accepted | 2026-12-12 |
| [0038](0038-monorepo-boundaries.md) | One repository, boundaries that make a split mechanical | Accepted | 2026-12-12 |
| [0039](0039-models-as-tools.md) | Small models ship as tools, with one runner in the shell | Accepted | 2026-12-12 |
| [0040](0040-one-collection-pattern.md) | One collection pattern: rows, actions and selection, laid out by the device | Accepted | 2026-12-13 |
| [0041](0041-capabilities-as-tools.md) | Capabilities are MCP-style tools, run by one action engine | Accepted | 2026-12-14 |
| [0042](0042-device-descriptors-and-surfaces.md) | Devices say what they are: descriptors, roles and surface families | Accepted | 2026-12-14 |
| [0043](0043-one-session-model.md) | One session model for shared lists, rooms, live play, quests, hand-off and casting | Accepted | 2026-12-14 |
| [0044](0044-one-invite.md) | One invite: a signed, sealed code for any session | Accepted | 2026-12-14 |
| [0045](0045-transport-by-need.md) | Transport by need: the app declares, the shell picks | Accepted | 2026-12-14 |
| [0046](0046-portable-jobs.md) | Portable jobs: a CloudEvents envelope around a pipeline run | Accepted | 2026-12-14 |
| [0047](0047-capability-tokens-and-egress.md) | Capability tokens for guests, sessions and devices, and one egress log | Accepted | 2026-12-14 |
| [0048](0048-one-definition-of-the-app-format.md) | One definition of the app format, one published address | Accepted | 2026-12-14 |
| [0049](0049-one-3d-ar-vr-engine.md) | One 3D, AR and VR engine: three.js, WebXR and the system viewers | Accepted | 2026-12-14 |
| [0050](0050-boardgame-io-for-board.md) | Keep the Board engine; do not adopt boardgame.io | Accepted | 2026-12-14 |
| [0051](0051-docs-site-on-a-library.md) | Public docs site on a library (Starlight), not built yet | Accepted | 2026-12-14 |
| [0052](0052-arcade-engines-on-a-library.md) | Keep the arcade runtimes; do not adopt Phaser or Kaplay | Accepted | 2026-12-14 |
| [0053](0053-one-design-language.md) | One design language: tokens, one icon set, navigation by size | Accepted | 2026-12-14 |
| [0054](0054-tauri-for-windows-and-linux.md) | Tauri 2 for the Windows and Linux app; the Mac stays on its Swift shell | Accepted | 2026-12-14 |
| [0055](0055-react-native-tvos.md) | Apple TV and Android TV from react-native-tvos, in a TV build only | Accepted | 2026-12-14 |
| [0056](0056-native-headsets.md) | Native headsets: the phone builds as windows, immersive scenes through each OS's own scene API | Accepted | 2026-12-14 |
| [0057](0057-the-watch-on-its-own.md) | The watch is a product: native parts, its own workouts, and a mailbox for when the phone is away | Accepted | 2026-12-14 |
| [0058](0058-a2ui-renderer-fit.md) | Keep our A2UI renderer; revisit the engine only if a maintained one covers functions and Hermes | Accepted | 2026-12-14 |
| [0059](0059-core-freeze.md) | Freeze the core: the renderer, boot and the native ops never change for a feature | Accepted | 2026-12-14 |
| [0060](0060-widgets.md) | Widgets: one small surface plus data sources, and Home as a page of blocks | Accepted | 2026-12-14 |
| [0061](0061-three-looks.md) | Three looks as token sets: Calm glass, Bento, Spatial cards | Accepted | 2026-12-14 |
| [0062](0062-workspaces.md) | Workspaces: people, groups, devices, apps and shared resources in one model, one grant model | Accepted | 2026-12-14 |
| [0063](0063-fast-start.md) | Fast start: first paint never waits for the network, heavy libraries load when used | Accepted | 2026-12-14 |
| [0064](0064-plain-words.md) | Pop-ups and errors use plain words; developer detail only in debug | Accepted | 2026-12-15 |
| [0065](0065-action-engine-v2.md) | Action engine v2: everything is run(capability, args, caller) | Accepted | 2026-12-15 |
| [0066](0066-storage-adapter.md) | One storage adapter, many backends, versioned schemas, sharded search | Accepted | 2026-12-15 |
| [0067](0067-app-spec-3.md) | App spec 3: modules, a JSON logic layer, app components, slots, tools and demos | Accepted | 2026-12-15 |
| [0068](0068-package-format.md) | One package format for apps, tools, widgets, looks, connectors, games and plugins | Accepted | 2026-12-15 |
| [0069](0069-sync-protocol-v1.md) | Sync protocol v1: version negotiation, route racing, live text, encrypted blobs | Accepted | 2026-12-15 |
| [0070](0070-renderer-queue.md) | Renderer queue: the only core changes in 2.7 (R1 to R4) | Accepted | 2026-12-15 |
| [0071](0071-sandbox.md) | Coded components and plugins run in a quickjs-ng sandbox | Accepted | 2026-12-15 |
| [0072](0072-scene-format.md) | One scene format for AR, VR, 2D and 3D | Accepted | 2026-12-15 |
| [0073](0073-notion-a2ui.md) | Notion-compatible data at the edges, A2UI for UI, spec 3 inside | Accepted | 2026-12-15 |
| [0074](0074-independent-devices.md) | Every device runs apps on its own (watch, TV included) | Accepted | 2026-12-15 |
| [0075](0075-engine-freeze.md) | Freeze the engine (shell, runtime, sync, spec, device, native, contracts) at the end of 2.7 | Accepted | 2026-12-15 |
| [0076](0076-bootstrap-json.md) | All UI is JSON; every device boots a frozen bootstrap JSON | Accepted | 2026-12-15 |
| [0077](0077-yaml-short-form.md) | YAML is the default app format, with a short form; build apps cheaply from a phone | Accepted | 2026-12-15 |
| [0078](0078-levels.md) | Levels: every UI piece and action at several heights, each YAML shorthand for the one below | Accepted | 2026-12-15 |
| [0079](0079-core-primitives-only.md) | The renderer holds primitives only; Notes/Notion and other app features live in JSON | Accepted | 2026-12-15 |
| [0080](0080-knip-unexport-undone.md) | The knip unexport of two core types (cc1121e3) was undone in 08071e74; no net change to core in v2.7.0 | Accepted | 2026-12-15 |
| [0081](0081-no-store-distribution.md) | Distribution without store accounts (signed APK, Obtainium/F-Droid, PWA on iPhone, unsigned ipa) | Accepted | 2026-12-17 |
| [0083](0083-contracts-for-2-8-natives-and-roles.md) | Contracts for the 2.8 natives, per-record roles and relay-run automations | Accepted | 2026-12-17 |
| [0084](0084-native-op-registry-2-8.md) | Native-op registry entries for the 2.8 ops | Accepted | 2026-12-17 |
| [0085](0085-video-state-binding.md) | Video bound to app state | Accepted | 2026-12-17 |
| [0086](0086-ar-physics-gravity-and-kept-poses.md) | AR physics: gravity and kept body poses in the native scene string | Accepted | 2026-12-17 |
| [0087](0087-game-haptics-speak.md) | Game haptics and speech cues | Accepted | 2026-12-17 |
| [0088](0088-per-record-roles-on-merge.md) | Per-record roles enforced on merge | Accepted | 2026-12-17 |
| [0089](0089-spec-is-the-source-of-every-app.md) | Spec is the source of every app | Accepted | 2026-12-17 |
| [0090](0090-core-ratchet.md) | Core ratchet: core access is granted in one owner-only file, and the core can only shrink | Accepted | 2026-12-17 |
| [0091](0091-extension-points.md) | Extension points outside core | Accepted | 2026-12-17 |
| [0092](0092-blocknote-editor.md) | The Notes editor is BlockNote | Accepted | 2026-12-18 |
| [0093](0093-app-replaces-alias.md) | An app can replace older apps by id (fold duplicates without losing data) | Accepted | 2026-12-18 |
| [0094](0094-freeze-honours-core-allow.md) | After v2.7.0 a core change is allowed iff an owner core-allow entry covers it | Accepted | 2026-12-19 |
| [0095](0095-editable-ai-layers.md) | The AI gets append-only prompt and skill layers: the person's (config) and the app's (utopia.assistant, off until accepted) | Accepted | 2026-12-19 |
| [0096](0096-renderer-host-port.md) | The renderer reaches the shell only through one host port | Accepted | 2026-12-19 |
| [0097](0097-workspace-packages.md) | Packages become npm workspaces with public surfaces; core becomes @utopia/core | Accepted | 2026-12-20 |
| [0098](0098-core-into-packages.md) | Core becomes two packages, @utopia/a2ui and @utopia/core | Accepted | 2026-12-20 |
| [0099](0099-device-features-port.md) | Device features: port lane/n1-device-features onto the package layout | Accepted | 2026-12-20 |
| [0100](0100-caldav-carddav-ical.md) | CalDAV, CardDAV and iCal reuse what exists; CardDAV is a connector, not a block | Proposed | 2026-12-20 |
| [0101](0101-semantic-memory.md) | Semantic memory is ADR 0066's embedder interface; a real model plugs in | Proposed | 2026-12-20 |
| [0102](0102-a2a-server.md) | Utopia speaks A2A (Agent2Agent) as a server, over the MCP server's tools | Proposed | 2026-12-20 |
| [0103](0103-voice-camera-everywhere.md) | Voice and camera everywhere are capabilities, not per-app code | Proposed | 2026-12-20 |
| [0104](0104-local-ops-load-dr-monitoring.md) | Load tests, disaster recovery and monitoring are three small local scripts, not hosted services | Proposed | 2026-12-20 |
| [0105](0105-shared-compute-federation-shared-ar.md) | Shared compute, federation and multi-person AR: reuse the relay, rooms and scene format; one small AR slice | Proposed | 2026-12-20 |
| [0106](0106-port-learnings.md) | What porting a real web page taught us: eighty-five generic gaps and improvements (tooling first, then look, Disclosure, compact Button, layout) | Accepted | 2026-12-20 |
| [0107](0107-embed-frame-isolation.md) | Embed frames load from their own document, not `srcdoc`, so the app's page policy never applies inside them | Accepted | 2026-12-20 |
| [0108](0108-secrets-device-only.md) | Secrets stay on the device; a key moves only by deliberate device-to-device hand-off | Accepted | 2026-12-20 |
| [0109](0109-tests-as-data.md) | App tests are data in the spec, generated by one script | Accepted | 2026-12-20 |
| [0110](0110-core-imports-nothing-above.md) | Core imports nothing above it; everything else plugs in | Accepted | 2026-12-21 |
| [0111](0111-basic-helpers-live-once-in-util.md) | Basic helpers live once in packages/util | Accepted | 2026-12-21 |
| [0112](0112-replace-handwritten-with-installed-libraries.md) | Replace hand-written modules with libraries already installed | Accepted | 2026-12-21 |
| [0113](0113-fold-tiny-packages.md) | Fold tiny packages into the packages that use them | Accepted | 2026-12-21 |
| [0114](0114-apps-are-data-script-is-sandboxed.md) | Apps are data; `script` is sandboxed pure logic | Accepted | 2026-12-21 |
| [0115](0115-nostr-part-names.md) | Nostr sync parts are named by what they hold | Accepted | 2026-12-21 |
| [0116](0116-member-lists-only-move-forward.md) | Member lists only move forward | Accepted | 2026-12-21 |
| [0117](0117-the-nfc-tag-filter-is-a-plugin.md) | The NFC tag filter is written by a config plugin; app.config.ts is unchanged | Accepted | 2026-12-22 |
| [0118](0118-an-arriving-screen-always-ends-visible.md) | An arriving screen always ends visible | Accepted | 2026-12-22 |
| [0119](0119-an-apps-folder-is-its-state-machine.md) | An app's folder is its state machine | Accepted | 2026-12-22 |
| [0120](0120-keys-move-by-hand-between-devices.md) | Keys move by hand, from one of your devices to another | Accepted | 2026-12-22 |
| [0121](0121-a2ui-numbers-with-grouping.md) | A2UI numbers written with thousands separators | Accepted | 2026-12-22 |
| [0122](0122-ten-symbol-share-codes.md) | Share codes have 10 symbols and go through argon2id | Accepted | 2026-12-22 |
| [0123](0123-new-media-under-the-content-key.md) | With device keys on, new media is sealed under the content key | Accepted | 2026-12-22 |
| [0124](0124-a-second-number-when-a-device-joins.md) | A second number when a device joins | Accepted | 2026-12-22 |
| [0125](0125-record-roles-restrict-nothing-today.md) | Record roles restrict nothing today | Accepted | 2026-12-22 |
| [0126](0126-introductions-sealed-to-the-joiner.md) | Play-together offers and answers are sealed to the joiner | Accepted | 2026-12-22 |
| [0127](0127-a-lead-on-a-repeating-reminder.md) | `before` on a repeating reminder | Accepted | 2026-12-22 |
| [0128](0128-android-goes-back-to-an-open-screen.md) | On Android a link to an open screen goes back to it | Accepted | 2026-12-22 |
| [0129](0129-embed-reads-by-permission.md) | An embedded app is drawn only where this app may read it | Accepted | 2026-12-22 |
| [0130](0130-no-keys-for-a-hidden-app.md) | A hidden app gets no shortcut keys | Accepted | 2026-12-22 |
| [0131](0131-an-embedded-view-keeps-its-runtime.md) | An embedded view keeps its runtime over a redraw | Accepted | 2026-12-22 |
| [0132](0132-a-widgets-header-opens-its-app.md) | A widget's icon and title open its app | Accepted | 2026-12-22 |
| [0133](0133-a-reminder-keeps-its-wall-time.md) | A repeating reminder keeps its wall-clock time | Accepted | 2026-12-22 |
| [0134](0134-the-week-starts-where-the-person-says.md) | A week starts where the person says | Accepted | 2026-12-22 |
| [0135](0135-an-edit-from-an-older-app-version.md) | An edit made under a renamed field's old name | Accepted | 2026-12-22 |
| [0139](0139-a-press-runs-the-latest-handler.md) | A header or tab press runs the latest handler | Accepted | 2026-12-22 |
| [0140](0140-a-held-device-list-is-settled-by-its-person.md) | A held device list is settled by its person | Accepted | 2026-12-22 |
| [0141](0141-a-recovery-note-that-proves-itself.md) | A recovery note that proves itself | Accepted | 2026-12-22 |
| [0142](0142-a-covered-app-knows-it-is-covered.md) | An app covered as it opens knows it is covered | Accepted | 2026-12-22 |
| [0143](0143-conflicts-from-before-a-lock-sealed-in-place.md) | Conflicts from before a lock are sealed in this device's file only | Accepted | 2026-12-22 |
| [0144](0144-a-shared-copy-nobody-can-read-is-put-back-by-its-owner.md) | A shared copy nobody can read is put back by its owner's device | Accepted | 2026-12-23 |
| [0145](0145-a-recovery-that-cannot-be-proven-asks-first.md) | A recovery that cannot be proven asks first | Accepted | 2026-12-23 |
| [0146](0146-what-a-merge-joins-moves-and-keeps-whole.md) | What a merge joins, moves and keeps whole | Proposed | 2026-12-23 |
| [0147](0147-a-large-files-pieces-are-its-own.md) | A large file's pieces are its own | Accepted | 2026-12-23 |
| [0148](0148-shipped-apps-ask-at-first-use.md) | An app that came with Utopia opens at once and asks at its first use | Rejected | 2026-12-23 |
| [0151](0151-rows-belong-by-id.md) | A row belongs to a thing by id, with its name beside it | Accepted | 2026-12-23 |
| [0152](0152-a-release-needs-a-passed-ci-run.md) | A release needs a passed CI run; a trailer is not proof | Accepted | 2026-12-23 |
| [0154](0154-device-features-loaded-when-used.md) | Device features load when an app uses one | Accepted | 2026-12-22 |
| [0155](0155-an-apps-own-page-colours.md) | An app may bring its own page colours, for light and for dark | Accepted | 2026-12-23 |
| [0159](0159-one-calendar-for-what-repeats.md) | One calendar for everything that repeats | Accepted | 2026-12-22 |
| [0160](0160-one-table-of-what-a-snapshot-holds.md) | One table of what a library snapshot holds | Accepted | 2026-12-22 |
| [0161](0161-an-apps-own-keys-and-one-way-back.md) | An app's own keys are in one table, and there is one way back | Accepted | 2026-12-22 |
| [0162](0162-a-save-announces-itself.md) | A save announces itself | Accepted | 2026-12-22 |
| [0163](0163-the-head-button-is-44-pixels.md) | The head bar's main action is as high as a finger needs | Accepted | 2026-12-23 |
| [0164](0164-double-brackets-link-a-note-again.md) | `[[` links a note again | Proposed | 2026-12-23 |
| [0167](0167-a-workspace-is-shared-as-one-membership.md) | A workspace is shared as one membership, and ownership can be handed over | Accepted | 2026-12-23 |
| [0168](0168-everything-sealed-moves-on-when-a-device-is-removed.md) | Everything sealed moves on when a device is removed | Accepted | 2026-12-23 |
| [0169](0169-phone-search.md) | An app's items in the system search, one switch per app | Accepted | 2026-12-23 |
| [0170](0170-the-mac-app-syncs-into-a-chosen-folder.md) | The Mac app syncs into a folder the person chooses | Accepted | 2026-12-23 |
| [0172](0172-devices-are-managed-through-their-workspace.md) | Devices are managed through the workspace they belong to | Accepted | 2026-12-23 |
| [0173](0173-only-2-8-8-and-later-sync-with-each-other.md) | 2.8.8 syncs and shares only with 2.8.8 or later | Superseded | 2026-12-23 |
| [0174](0174-the-shell-downloads-the-rest-signed.md) | The shell downloads the rest, signed | Proposed | 2026-12-24 |
| [0175](0175-twenty-one-changes-to-core-recorded-afterwards.md) | Twenty-one changes to core in 2.8.8, recorded afterwards | Accepted | 2026-12-24 |
| [0176](0176-a-change-back-is-still-a-change.md) | A change put back before a share round is still a change | Accepted | 2026-12-26 |
| [0177](0177-notion-is-one-kind-of-file-not-our-own-importer.md) | Notion is one kind of file, not an importer of our own | Accepted | 2026-12-27 |
| [0178](0178-a-screen-without-a-name-shows-none.md) | A screen that has not named itself yet shows no name | Accepted | 2026-12-27 |
| [0179](0179-a-change-back-in-the-own-sync.md) | A change put back is still a change in a person's own sync | Accepted | 2026-12-27 |
| [0180](0180-a-backups-files-in-a-file-beside-it.md) | A backup's photos and recordings go in a second file beside it | Accepted | 2026-12-27 |
| [0181](0181-a-folder-file-is-written-only-if-unchanged.md) | A folder's file is written only if nobody changed it since it was read | Accepted | 2026-12-27 |
| [0182](0182-compare-sync-libraries-before-our-own-merge-grows.md) | Stay with our own merge for now; Yjs is the one to move to if it falls behind again | Accepted | 2026-12-27 |
| [0183](0183-an-iphones-live-status-is-kept-with-its-own-id.md) | An iPhone's live status is kept with its own id | Accepted | 2026-12-27 |
| [0186](0186-a-backup-counts-once-it-was-read-back.md) | A backup counts as good once it was read back and compared | Accepted | 2026-12-27 |
| [0187](0187-five-things-we-stop.md) | Five things we stop: untested apps in front, new AR, watch and car work, a second desktop app, copying Notion, release machinery | Accepted | 2026-12-27 |
| [0188](0188-one-gate-for-what-leaves-an-apps-screen.md) | One gate for what leaves an app's own screen | Accepted | 2026-12-27 |
| [0189](0189-big-workflows-go-out-by-webhook.md) | Small rules stay built in, big ones go out by webhook | Accepted | 2026-12-27 |
| [0190](0190-what-waits-for-a-removed-apps-lock.md) | What waits for a removed app's lock goes with the removed copy | Accepted | 2026-12-27 |
| [0191](0191-an-installed-connector-is-kept-as-it-came.md) | An installed connector is kept as it came, and its key stays with its address | Accepted | 2026-12-27 |
| [0192](0192-the-crash-screen-offers-a-report.md) | The crash screen offers a report | Proposed | 2026-12-27 |
| [0193](0193-what-a-device-without-the-key-types-stays-on-it.md) | What is typed in a locked app on a device without its key stays on that device | Accepted | 2026-12-27 |
| [0194](0194-a-signed-app-says-when.md) | A signed app says when it was signed, so an older copy is asked about | Accepted | 2026-12-27 |
| [0195](0195-an-app-says-which-starting-lists-are-real.md) | An app says which of its starting lists are real | Accepted | 2026-12-27 |
| [0196](0196-a-synced-series-notes-what-google-moved.md) | A synced series notes which showings Google moved | Accepted | 2026-12-27 |
| [0198](0198-only-2-8-10-and-later-sync-with-each-other.md) | Only 2.8.10 and later sync with each other | Accepted | 2026-12-27 |
| [0199](0199-only-what-2-8-9-holds-opens.md) | Only what a device on 2.8.9 holds must open | Accepted | 2026-12-27 |
| [0200](0200-a-game-stays-in-its-frame.md) | A game stays in its frame | Accepted | 2026-12-27 |
| [0201](0201-known-faults-in-the-core-are-put-right.md) | The known faults in the frozen core are put right in 2.8.10 | Accepted | 2026-12-27 |
| [0203](0203-what-runs-out-is-said-in-time.md) | What runs out is said in time, and a change needs an installer only for native code | Accepted | 2026-12-27 |
| [0204](0204-counting-is-in-the-format-once.md) | What every counting app repeats is in the format once | Accepted | 2026-12-27 |
| [0206](0206-a-locked-apps-questions-are-sealed-in-the-folder.md) | A locked app's questions are sealed in the sync folder too | Accepted | 2026-12-27 |
| [0207](0207-two-texts-that-never-met-are-a-question.md) | Two texts that never met are a question | Accepted | 2026-12-27 |
| [0208](0208-optional-parts-live-outside-the-core.md) | Optional parts live outside the core | Accepted | 2026-12-27 |
| [0209](0209-the-car-lives-outside-core.md) | The car lives outside core | Accepted | 2026-12-27 |
| [0212](0212-a-theme-pack-may-dress-the-look.md) | A theme pack may bring its own page, shadows, icon tile and type | Accepted | 2026-12-28 |

## Writing a new one

Copy any record. Number it next, keep the five headings (Context, Decision, Why, Alternatives considered, Consequences), add a row above, and link it from the pages it affects. The older design notes in [docs/design](../contributor/index.md#read-next) stay as the long form behind several of these, for example [Everywhere](../design/everywhere.md), [Mac app](../design/mac.md), [MCP](../design/mcp.md) and [core in 2,000 lines](../design/core-2k.md).

- R88 (ADR 0085): phone tile labels keep the system font; the look mono label family applies on web only.
