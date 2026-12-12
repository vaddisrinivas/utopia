# Feature checklist

Back to the [contributor guide](index.md). Use it before a feature lands. The [decisions](../decisions/index.md) say why we work this way.

- [ ] **Smallest change.** Could a maintained library or config do it ([ADR 0009](../decisions/0009-libraries-over-handwritten-code.md))? Is any code more than it needs to be?
- [ ] **No feature deleted.** Nothing a user could do yesterday stops working, or it is an explicit decision with a record.
- [ ] **Test for each behaviour.** A test fails before the change and passes after.
- [ ] **Strings.** Every new UI string goes through `src/shell/strings` in all 15 languages.
- [ ] **Privacy.** No personal data in seeds, tests, logs or docs. No secret in a URL.
- [ ] **Permissions.** Any new native call is declared, gated and shown on the consent screen.
- [ ] **Sync.** Does it change sync content? If so, see [sync format](../maintainer/sync-format.md).
- [ ] **Maintenance cost.** What must be kept working over the next year: tests, devices, libraries, docs. Write it in the PR.
- [ ] **Docs.** The guide page and the in-app Help change with the feature ([docs map](../index.md)).
- [ ] **No usage metrics.** A feature does not measure time spent in the app or how often it is used. Success is judged by what people do with their data, not by usage counts.

## Principles

- Measure outcomes the user asked for, never attention or time in app.
- Remove nothing a user relied on without a decision record.
