import LottieView, { type AnimationObject } from "lottie-react-native";

/** Phones (still: first frame, no playback): lottie-react-native, from the animation data the Lottie component fetched. */
export default function LottiePlayer({ data, size, loop, still }: { data: object; size: number; loop: boolean; still?: boolean }) {
  return <LottieView source={data as AnimationObject} autoPlay={!still} loop={loop && !still} style={{ width: size, height: size }} />;
}
