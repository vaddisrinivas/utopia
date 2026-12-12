# Utopia documentation

Utopia runs small apps that are plain JSON files, on your phone, Mac and browser, with your data on your devices. These docs are layered like an onion. Start at the layer that matches you and go inward only when you need to.

```mermaid
flowchart TB
  subgraph U["User: use Utopia"]
    subgraph D["Developer: make apps"]
      subgraph C["Contributor: change the code"]
        M["Maintainer: release, secure, sustain"]
      end
    end
  end
  AI["AI on every layer: Ask Utopia, app generation, MCP, coding agents"] -.-> U
  AI -.-> D
  AI -.-> C
  AI -.-> M
```

| Layer | For | You can | Start here | AI skill file |
| --- | --- | --- | --- | --- |
| **User** | Anyone using Utopia | Run and Ask apps, sync devices, keep data private, back up | [docs/user](user/index.md) | [skills/user.md](skills/user.md) |
| **Developer** | People making apps | Write or generate an app file, check it, test it, publish it | [docs/developer](developer/index.md) | [skills/developer.md](skills/developer.md) |
| **Contributor** | People changing Utopia itself | Add a component, op or tool; fix the shell, runtime or renderer | [docs/contributor](contributor/index.md) | [skills/contributor.md](skills/contributor.md) |
| **Maintainer** | People who release and look after it | Cut a release, run the device checks, handle dependencies and security | [docs/maintainer](maintainer/index.md) | [skills/maintainer.md](skills/maintainer.md) |

Each layer builds on the one outside it: developers need the user guide, contributors need what developers know, maintainers need all of it. Each landing page names the layer below and the layer above it.

## Why it is built this way

[Decisions](decisions/index.md) are short records of the big choices: why the app format is A2UI, why apps are data and never code, why there is no Utopia server, why sync is a CRDT over Nostr, and more. Read them when you ask "why this and not that".

## AI on every layer

- **User**: the Ask bar and the Assistant ([Ask Utopia](guide/assistant.md)) read, add and change your data, run actions and install apps. Voice and Shortcuts reach the same actions.
- **Developer**: describe an app and an AI model makes it ([Make an app](guide/making-apps.md)); `utopia-check` and the JSON Schema keep generated files honest; outside agents can reach your apps over [MCP](guide/mcp.md).
- **Contributor**: the repo carries agent guidance ([AGENTS.md](../AGENTS.md)) and tests that keep AI-written changes honest.
- **Maintainer**: the release gate, device matrix and licence gate are scripted so an agent can run them.

The `docs/skills/` files are written for AI coding agents: one per layer, in the paths in the table above.

## Where the files live

- Task guides for people using Utopia are in [guide/](guide/index.md). They are also the in-app Help (Settings, Help).
- The generated [reference](reference/index.md) (app file, components, actions, native ops, connectors, triggers, types) is written from the code by `npm run docs`.
- Design notes in [design/](design/) are the long form behind decisions and features.
- [THREAT-MODEL.md](THREAT-MODEL.md), [STORE-CHECKLIST.md](STORE-CHECKLIST.md) and [tools/](tools/COVERAGE.md) support the maintainer layer.

The layer pages link into these folders instead of copying them, so each fact has one home.
