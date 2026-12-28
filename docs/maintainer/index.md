# Maintainer guide

**Layer 4 of 4.** Releasing and looking after Utopia. Outside you: the [contributor guide](../contributor/index.md). Back to the [map](../index.md).

## Who this is for

Whoever merges changes, cuts releases, owns the signing keys and store accounts, and answers security reports. You know the codebase ([contributor](../contributor/index.md)) and the app format ([developer](../developer/index.md)).

## What you can do

| Task | Page |
| --- | --- |
| Cut a release, recover a failed one, mirror to public `main` | [Release process](release.md) |
| Change something without a new installer; what runs out and when | [Without a release](without-a-release.md) |
| Know what each CI workflow does and what blocks a merge | [CI workflows](ci.md) |
| Run the device matrix before tagging | [Device matrix](devices.md) |
| Keep dependencies current, licences clean | [Dependencies and licences](dependencies.md) |
| Handle security, keys and reports | [Security](security.md) |
| Know what makes the builds hard to tamper with, and what cannot be | [App hardening](app-hardening.md) |
| Set up issue labels, post first issues | [Labels and first issues](labels.md) |
| Change any versioned format (contracts, schemas, goldens, CI gate) | [Contracts](contracts.md) |
| Change sync safely: wire format, versions, migrations | [Sync format and versioning](sync-format.md) |
| Version the app-file schema, deprecate keys | [Schema versions and deprecation](spec-versions.md) |
| Review catalog apps, trust a third-party source | [Catalog review and sources](catalog-trust.md) |
| Build for stores | [Store builds](store-builds.md), [Store checklist](../STORE-CHECKLIST.md) |
| Understand a past choice | [Decisions](../decisions/index.md) |
| Upgrade the Expo SDK on a canary | [Expo upgrade playbook](expo-upgrade.md) |
| Respond to an incident or a report | [Incident runbook](incident.md), [service targets](slo.md) |
| Sign keys, roles, deprecation, format versions | [Signing ceremony draft](drafts/H092-signing-key-ceremony.md), [roles](roles.md), [deprecation](deprecation.md), [spec versioning](spec-versioning.md) |
| Decide what the owner decides | [Owner drafts](drafts/index.md) |
| Browse the docs of an older release | [Versioned docs plan](versioned-docs.md) |

## Principles

- **One release, after every device passes** ([ADR 0015](../decisions/0015-one-release-after-device-checks.md)). Nothing is pushed or tagged mid-wave.
- **No server of ours** ([ADR 0003](../decisions/0003-local-first-no-server.md)). There is no production backend to patch; the surfaces are the web build, the signed catalog, release artifacts and the optional relay code.
- **Secrets never enter the repo.** Signing keys, keystores, notary profiles and tokens come from the environment or the maintainer's machine. Scan history for emails, phone numbers and keys before any public push.
- **No feature lost** ([ADR 0009](../decisions/0009-libraries-over-handwritten-code.md)). Upgrades and swaps are accepted on parity.
- **Docs are part of the release.** `npm run docs` and its test keep the reference and the in-app Help current.

## What a healthy week looks like

1. Renovate PRs (weekly, Monday before 6am) pass CI and automerge for patch and minor; majors wait for review ([dependencies](dependencies.md)).
2. The nightly [Devices](ci.md#devices) workflow is green, or its failures are triaged. It does not block.
3. Security reports through GitHub's private advisory form get an answer ([security](security.md)).

## AI at this layer

Release steps, device checks and the licence gate are scripts, so an agent can run them and report; it must not push, tag, deploy, sign or touch store accounts without the maintainer's explicit go-ahead. [skills/maintainer.md](../skills/maintainer.md) is the agent guide for this layer.

## Layers

Outside: [Contributor](../contributor/index.md), [Developer](../developer/index.md), [User](../user/index.md).
