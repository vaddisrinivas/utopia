# Incident runbook

Back to the [maintainer guide](index.md). Targets: [service and quality targets](slo.md). Reports: [SECURITY.md](../../SECURITY.md) and [security](security.md).

Utopia has no server of ours to page ([ADR 0003](../decisions/0003-local-first-no-server.md)). An incident is almost always a bad release, a bad app in the catalog, a leaked key, or a vulnerability report.

## 1. Triage (within the report SLA)

1. Write down: what happened, what version, what platform, who can see it.
2. Classify: **critical** (data loss, plaintext leaving the device, a tampered app installing, a leaked signing key), **high** (an app doing more than its consent screen says), **medium**, **low**.
3. Reproduce with a crafted app file or a sync trace. Keep the reproduction private until a fix ships.

## 2. Contain

- **Bad app in the catalog**: put it right or remove it in `apps/`, sign the list into a checkout of the `apps` branch (`npx tsx scripts/publish.mts <that folder>`), push that branch, then run `pages.yml`. Phones carry the catalog inside and get it with `scripts/release.sh vX.Y.Z --fast`. (`npm run publish:apps` writes to `../utopia-apps`, not to the live list.) Devices pin the publisher, so a bad update still needs the signing key; if it is not signed by that key, devices refuse it.
- **Bad release**: stop the rollout (store and Pages), do not tag more builds. Mark the release as withdrawn in its notes.
- **Leaked publisher key** (`.utopia-key`): rotate and re-sign using [publisher keys](../guide/publisher-keys.md). Record the time of the leak.
- **Leaked store or Apple credential**: revoke it in the store account first, then rotate the secret in CI.

## 3. Fix

1. Fix with a test that fails before and passes after ([threat model](../THREAT-MODEL.md), triage in [security](security.md)).
2. Ship the fix through the normal gate. A serious fix may be released faster, but the device checks still run ([ADR 0015](../decisions/0015-one-release-after-device-checks.md)).

## 4. Tell people

- Publish a note in the GitHub release and a GitHub security advisory for a vulnerability (CVE if the owner agrees).
- Tell the reporter the fix date, and credit them if they want it.
- A status page needs a host the owner chooses. Until then the release notes and the advisory are the status.

## 5. Review

Within a week: a short write-up in the advisory (timeline, cause, what changed in the threat model, what to test next time). Add a row to the threat model if the class is new.

## Roles

One maintainer today. Who may act for each step is in [roles](roles.md). Draft for a second person: [drafts](drafts/index.md).
