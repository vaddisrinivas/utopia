// Wire format from scene audio sources to a native player (AVAudioEnvironmentNode on iOS, the platform spatializer on Android). One schema; the native side reads exactly this.
import { z } from "zod";

export const NativeAudioVoice = z.object({
  id: z.string(), asset: z.string(), loop: z.boolean(), spatial: z.boolean(),
  /** 0..1 level after distance falloff */ gain: z.number().min(0),
  /** -1 left … 1 right */ pan: z.number().min(-1).max(1),
  position: z.tuple([z.number(), z.number(), z.number()]),
});
export const NativeAudioFrame = z.object({ v: z.literal(1), listener: z.object({ position: z.tuple([z.number(), z.number(), z.number()]), forward: z.tuple([z.number(), z.number(), z.number()]), up: z.tuple([z.number(), z.number(), z.number()]) }), voices: z.array(NativeAudioVoice) });
export type NativeAudioFrame = z.infer<typeof NativeAudioFrame>;
