// Two people change the same thing in a shared app: both versions are kept, it is asked once, and the answer takes effect on every device (416, 418).
// Four devices that share no memory: a copy of the whole library each.
// The cases are in share-answers-env.ts, which reads the shell's screens (`apps/system`): named here so that test/apps-usage.json runs this file when an app changes.
import { shareAnswers } from "./share-answers-env";

shareAnswers("in a workspace and own sync", true, true);
