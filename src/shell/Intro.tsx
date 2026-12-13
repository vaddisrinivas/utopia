import { useEffect, useState } from "react";
import { View } from "react-native";
import { theme } from "../renderer/theme";
import { Sheet } from "../renderer/ui";
import { SysApp } from "./sys";
import { closeIntro, closed, introDue, markIntro, opened } from "./introState";

export { introSeen, introDue, introWays, showIntro } from "./introState";

/** The welcome (system app `intro`) in a sheet: opens once per device, when the router is `ready` (the page it opened on counts), and whenever Settings asks. */
export function Intro({ path, ready, locked }: { path: string; ready: boolean; locked: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => introDue(path, locked) && (markIntro(), setOpen(true))); // marked as soon as it shows, so closing any way counts
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once: a later move to another page isn't a launch
  useEffect(() => {
    const show = () => setOpen(true), hide = () => setOpen(false);
    opened.add(show); closed.add(hide);
    return () => void (opened.delete(show), closed.delete(hide));
  }, []);
  return (
    <Sheet open={open} onClose={closeIntro}>
      <View style={{ width: "100%", maxWidth: 420, maxHeight: "100%", backgroundColor: theme.color.bg, borderRadius: theme.round.lg, borderWidth: 1, borderColor: theme.color.border, padding: theme.space(6) }}>
        {open ? <SysApp id="intro" /> : null}
      </View>
    </Sheet>
  );
}
