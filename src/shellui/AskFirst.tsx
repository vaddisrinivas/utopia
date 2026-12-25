import { useEffect, useSyncExternalStore } from "react";
import { answer, question } from "@utopia/device/askFirst";
import { Sheet } from "@utopia/core/ui";
import { listen } from "@utopia/util/changes";
import { SysApp } from "./sysHost";

/** Over a running app: the consent page for the one new thing the person just tapped (packages/device/askFirst.ts). Closing it answers nothing. */
export function AskFirst({ id }: { id: string }) {
  const q = useSyncExternalStore(listen, question, question), mine = q?.id === id ? q : undefined;
  useEffect(() => () => { if (question()?.id === id) answer(); }, [id]);
  return <Sheet open={!!mine} onClose={() => answer()} panel>{mine && <SysApp id="consent" params={{ id, only: JSON.stringify(mine.things) }} />}</Sheet>;
}
