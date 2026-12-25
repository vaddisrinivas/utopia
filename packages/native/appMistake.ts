import { UserError } from "@utopia/util/say";

/** A call the app file got wrong (a missing or impossible argument), which only its author can put right: the person reads whose mistake it is, the author reads `why`. */
export const appMistake = (why: string) => new UserError("This app has a mistake in it, for its author to fix: {why}", { why });
