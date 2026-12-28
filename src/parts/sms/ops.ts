// The code in the next text the person approves (native smsCode): Google's SMS User Consent (modules/utopia-sms), so never READ_SMS.
import { requireOptionalNativeModule } from "expo-modules-core"; // what "expo" re-exports; unit tests can load this one
import { isAndroid, isIOS } from "@utopia/util/platform";
import { UserError } from "@utopia/util/say";
import { codeIn } from "@utopia/util/text";

export async function run() {
  const sms = isAndroid() ? requireOptionalNativeModule<{ receive(): Promise<string | null> }>("UtopiaSms") : null;
  if (!sms) throw new Error(isAndroid() ? "Reading codes from texts needs the newest Utopia app" : `Reading a code from a text isn't possible on this device: ${isIOS() ? "tap the code the keyboard offers" : "type the code"}`);
  const msg = await sms.receive(); // null: declined; it fails after 5 minutes without a text
  if (msg == null) return undefined;
  const code = codeIn(msg);
  if (!code) throw new UserError("That text has no code in it");
  return code;
}
