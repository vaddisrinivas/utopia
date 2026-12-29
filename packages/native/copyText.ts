import * as Clipboard from "expo-clipboard";
import { UserError } from "@utopia/util/say";
import { toast } from "@utopia/util/toast";

/** Copies, and only then says `done`. A browser that refuses answers false instead of throwing, so "Copied" was said of a token that is shown once. */
export const copyText = async (text: string, done?: string) => {
  if ((await Clipboard.setStringAsync(text).catch(() => false)) === false) throw new UserError("Couldn't copy that");
  if (done) toast(done);
};
