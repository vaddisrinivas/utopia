# User guide

**Layer 1 of 4.** Outermost layer: using Utopia. Up next: [developer](../developer/index.md), for making your own apps. Back to the [map](../index.md).

## Who this is for

Anyone who has Utopia on a phone, Mac or browser, and wants their apps and data to work, stay private and follow them across devices. You need no code and no account.

## What you can do

### Get going

- [Getting started](../guide/getting-started.md): find your way around, get apps, install the web app.
- [Using the web app](web-app.md): what a browser cannot do, and what to use instead.
- [What works where](../guide/devices.md): which phone features, permissions and diagnostics each device has. A web browser cannot do everything a phone can; every app says what will not work on yours.
- [Languages](../guide/languages.md): eleven languages, right to left, Translate this app.
- [Appearance and accessibility](../guide/themes-accessibility.md): light or dark, text size, contrast, reduced motion.

### Use your apps

- [Ask Utopia](../guide/assistant.md): type "add oat milk to my shopping list" on Home. Every change can be undone, and removals ask first.
- [Home screen and widgets](../guide/home.md), [folders and child apps](../guide/child-apps.md), [one app only](../guide/one-app.md).
- [Search](../guide/search.md) across every app, on the device.
- [Writing, links and sketches](../guide/writing.md), [barcodes and QR codes](../guide/barcodes.md), [drawing and charts](../guide/drawing.md), [health data](../guide/health.md), [calendars](../guide/calendars.md).
- [Modes](../guide/modes.md): Work, Sleep, Drive and your own.
- [Workflows](../guide/workflows.md) and [background runs](../guide/background-runs.md): rules that run on items, time, battery, network or place; the [always-on runner](../guide/runner.md) for when no device is awake.
- [Siri, Assistant and Gemini](../guide/voice.md), [action links and NFC](../guide/action-links.md), [share into Utopia](../guide/share-into.md).

### Your data and your devices

- [Storage and sync](../guide/storage.md): this device, a folder, Google Drive, Drime, your own relay, or all your devices (end-to-end encrypted, no server of ours).
- [Data and backup](../guide/data-backup.md): back up, restore, undo, version history.
- [Import](../guide/importers.md) from Notion, Todoist, Google Keep, Apple Notes or CSV.
- [Sharing apps and data](../guide/sharing.md): live shared data with roles.

### Privacy and control

- [Privacy dashboard](../guide/privacy.md): what each app read, called and shared, with a switch for each.
- Every app lists the permissions and sites it wants on a consent screen before it runs.
- Sync is encrypted on your device. Relays see a random id and ciphertext. See the plain-language [threat model](../THREAT-MODEL.md).
- Web passkeys are off unless you turn them on ([why](../decisions/0014-no-passkeys-by-default.md)).
- [Publisher keys](../guide/publisher-keys.md): how apps are signed and updates checked.

### Connect outside services

- [Connectors](../guide/connectors.md) and [MCP](../guide/mcp.md): add your own MCP servers once and choose which apps and the Assistant may use them.

## AI at this layer

Ask Utopia is the AI for users. It uses the AI you bring (Claude, Gemini, OpenAI, OpenRouter, your own server such as Ollama, or the browser's on-device model), straight from your device. See [Make an app](../guide/making-apps.md) for the AI settings. For an AI coding agent helping a user, read [skills/user.md](../skills/user.md).

## Layers

- Below you (further in): [Developer](../developer/index.md).
- Other layers: [Contributor](../contributor/index.md), [Maintainer](../maintainer/index.md).
- Why Utopia works this way: [Decisions](../decisions/index.md), start with [no Utopia server](../decisions/0003-local-first-no-server.md) and [end-to-end encryption](../decisions/0005-end-to-end-encryption.md).
