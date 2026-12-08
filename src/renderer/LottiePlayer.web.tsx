import { useEffect, useRef } from "react";

/** Web: lottie-web's light build (SVG, no expressions, no eval), so the content policy needs no 'unsafe-eval'. Loaded on first use. */
export default function LottiePlayer({ data, size, loop, still }: { data: object; size: number; loop: boolean; still?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let anim: { destroy(): void } | undefined, gone = false;
    import("lottie-web/build/player/lottie_light").then(({ default: lottie }) => {
      if (!gone && box.current) anim = lottie.loadAnimation({ container: box.current, renderer: "svg", loop: loop && !still, autoplay: !still, animationData: structuredClone(data) });
    });
    return () => { gone = true; anim?.destroy(); };
  }, [data, loop, still]);
  return <div ref={box} style={{ width: size, height: size }} />;
}
