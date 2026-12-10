// Ask Utopia. The screen (shell/Chat.tsx) and the AI SDK under it load a moment after start-up, not with the app's first load.
import { useEffect, useState, type ComponentType } from "react";

let Screen: ComponentType | null = null, loading: Promise<unknown> | null = null;
const load = () => (loading ??= import("../shell/Chat").then((m) => (Screen = m.default)));
setTimeout(load, 3000); // ready by the time you open it

export default function Chat() {
  const [, ready] = useState(!!Screen);
  useEffect(() => void (Screen || load().then(() => ready(true))), []);
  return Screen ? <Screen /> : null;
}
