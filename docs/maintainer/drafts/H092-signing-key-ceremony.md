# H092: Publisher signing-key ceremony (runbook draft)

**Status: draft, owner performs the ceremony.** The agent wrote the steps; the owner does them on their own machines. No key material is ever typed into chat, a file in the repo, or CI.

Background: the publisher key (`.utopia-key`, ed25519) signs the catalog and is local only ([security](../security.md), [publisher keys](../../guide/publisher-keys.md)). A recovery key lets the key move ([publisher keys, recovery](../../guide/publisher-keys.md#recovery-key)). Today the key lives on one machine.

## Ceremony (once, on the owner's machine, offline where possible)

1. **Prepare.** Use an offline Mac or a clean external disk. Do not use a machine that syncs the key folder.
2. **Make the recovery key.** `UTOPIA_RECOVERY_KEY=<path on the USB stick> npx tsx scripts/publish.mts <apps repo> --recovery-init`. The path is on the stick, never in the repo.
3. **Split the backup.** Two copies on two physical media, stored in two places the owner controls (for example home and a safe). Record where, not what.
4. **Verify the backup.** Restore the key from one copy into a temp folder and run `npx tsx scripts/sign.mts` on a test app. Compare the public key. Delete the temp copy.
5. **Announce.** Run `--recovery-init` before it is needed: a device only trusts a recovery key it saw announced earlier.

## Drills (every six months)

1. Rotate on a test catalog (`--rotate` with the recovery key). Check that a test device follows the move note and refuses an unsigned change.
2. Revoke on a test catalog (`--revoke`). Check that devices refuse the old key.
3. Record the date and the result in the release notes' security section (no key material).

## If the key leaks

Follow [incident runbook](../incident.md#2-contain): rotate, re-sign, announce, record the time.

## Owner checklist

- [ ] Backup media chosen and stored (locations recorded privately, not in the repo)
- [ ] Recovery announced on the live catalog
- [ ] First drill done
- [ ] Gitleaks scan still clean after the ceremony (`.gitleaks.toml`)
