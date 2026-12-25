// A file an app names (a photo, a recording, an attachment) that isn't on this device. The device library knows; the screens that would show it ask here.
/** What to say in the file's place: "" when it is here; undefined, at once, when there is nothing to look up. */
export const elsewhere: { note(uri: string): Promise<string> | undefined } = { note: () => undefined };
