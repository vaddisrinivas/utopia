// Wires media.trim / media.render (ADR 0084) into the native registry. WAV trims run here with no codec; other formats answer a typed `unsupported`.
import { defineNative, registerOps2_8, type Call } from "@utopia/native/registry";
import { hand, plainName } from "@utopia/native/ownFiles";
import { mediaRender, mediaTrim, trimWav, type TrimArgs } from "@utopia/capabilities/media/ops";

export type MediaIo = { read: (uri: string) => Promise<Uint8Array>; write: (name: string, b: Uint8Array) => Promise<string> };
const fileIo: MediaIo = {
  read: async (u) => { const { File } = await import("expo-file-system"); return new File(u).bytes(); },
  write: async (name, b) => { const { File, Paths } = await import("expo-file-system"), f = new File(Paths.cache, name); f.create({ overwrite: true }); f.write(b); return f.uri; },
};
export function wireMedia(io: MediaIo = fileIo) {
  registerOps2_8();
  defineNative("media.trim", {
    run: ({ args, app }: Call) => mediaTrim(args, {
      trim: /\.wav$/i.test(String((args as { src?: unknown })?.src ?? "")) ? async (a: TrimArgs) => hand(app, await io.write(plainName(a.into ?? `trim-${Date.now()}.wav`), trimWav(await io.read(a.src), a.from, a.to))) : undefined,
    }),
  });
  defineNative("media.render", { run: ({ args }: Call) => mediaRender(args, {}) });
}
wireMedia();
