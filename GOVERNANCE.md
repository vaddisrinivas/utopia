# Governance

Utopia is a small project with a single maintainer today. This file says how decisions get made, so contributors know what to expect and so that more maintainers can join without surprises.

## Roles

- **Maintainer** (see [CODEOWNERS](.github/CODEOWNERS)): merges, tags and publishes releases, holds the signing keys and the final say.
- **Contributor:** anyone who opens an issue or pull request ([CONTRIBUTING.md](CONTRIBUTING.md)). Regular, careful contributors can be invited as maintainers; the existing maintainers decide by agreement.

## How decisions are made

- Small changes: a reviewed pull request with passing CI. A fix comes with a test.
- Anything non-obvious (a dependency, a format, a security rule, a platform choice): a short decision record in [docs/decisions](docs/decisions/index.md) with its status, opened as a pull request so people can object before it lands. Superseding a record is a new record.
- Disagreement: discuss on the issue or pull request; if it stalls, the maintainers decide and write the reason down.

## Security-sensitive areas

Changes to signing (`packages/spec/sign.ts`), sync (`packages/runtime/session/sync.ts`), the permission gate (`packages/runtime/package.ts`), the workflows and the release process need a maintainer's review ([CODEOWNERS](.github/CODEOWNERS)). The [threat model](docs/THREAT-MODEL.md) says what they protect.

## Releases and compatibility

One release follows every device check ([ADR 0015](docs/decisions/0015-one-release-after-device-checks.md)); the [release process](docs/maintainer/release.md) is public, and every release is signed and attested.

## Conduct, support, licence

[Code of conduct](CODE_OF_CONDUCT.md) · [support](SUPPORT.md) · [security reports](SECURITY.md) · [licence](LICENSE).
