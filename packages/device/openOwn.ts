// A device its workspace's owner locked as a whole, and that owner silent for 30 days: its person opens their own things again (ADR 0172). A thief can wait too, or set
// the clock, so whoever has a sync code types it. The workspace's apps stay shut.
import { mayOpenOwn, openOwn } from "@utopia/net/manage";
import { secret } from "@utopia/net/secrets";
import { canCheck, check } from "@utopia/sync/applock";
import { UserError, w } from "@utopia/util/say";
import { library } from "./device";
import { onTheirList } from "./notTheirs";

/** The code they sync with. Not one that was only made for them (`vaultCode`) and never shown, nor their manager's: asking for that would shut them out for good. */
const ownCode = () => { const c = library.syncConfig() ?? (library.folderAt() ? { code: library.vaultCode() } : null); return c && !onTheirList() ? c.code : ""; };
/** What the lock screen offers: nothing yet, the sync code, or this device's own check. */
export const opensBy = (): "" | "code" | "check" => (!mayOpenOwn() ? "" : ownCode() ? "code" : "check");
const plain = (code: string) => code.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
/** Opens them, or throws a sentence. A wrong code changes nothing and isn't counted. `sure`: they read that nothing can be asked here. Returns what is left to confirm, or "". */
export async function openMine(typed: string, sure: boolean): Promise<string> {
  if (!mayOpenOwn()) return openOwn(), ""; // says why
  secret("sync", true); // a code that can't be read now is no missing one
  const own = ownCode();
  if (own) { if (plain(typed) !== plain(own)) throw new UserError("That isn't your sync code."); }
  else if (await canCheck()) { if (!(await check(w("Open your own things")))) throw new UserError("It didn't open: try again."); }
  else if (!sure) return w("This device has no unlock of its own, so whoever holds it can open your own things. Press again to open them.");
  openOwn();
  return "";
}
