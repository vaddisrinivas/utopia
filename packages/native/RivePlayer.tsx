import Rive, { type RiveRef } from "rive-react-native";
import { useEffect, useRef } from "react";

export type RiveProps = { url: string; machine?: string; inputs: Record<string, unknown>; size: [number, number]; still: boolean; onEvent: (name: string, data: Record<string, unknown>) => void; onError: (message: string) => void };
/** Phones: rive-react-native. The state machine's inputs follow the app's values; its events come back as actions. */
export default function RivePlayer({ url, machine, inputs, size, still, onEvent, onError }: RiveProps) {
  const ref = useRef<RiveRef>(null);
  useEffect(() => {
    if (machine) for (const [k, v] of Object.entries(inputs)) if (typeof v === "boolean" || typeof v === "number") ref.current?.setInputState(machine, k, v);
  }, [machine, inputs]);
  return (
    <Rive ref={ref} url={url} stateMachineName={machine} autoplay={!still} style={{ width: size[0], height: size[1] }}
      onRiveEventReceived={(e) => onEvent(String(e.name), (e.properties ?? {}) as Record<string, unknown>)} onError={(e) => onError(e.message)} />
  );
}
