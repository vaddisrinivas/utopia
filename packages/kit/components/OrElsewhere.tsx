import { useEffect, useState } from "react";
import { Text } from "react-native";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { w as tw } from "@utopia/core/host";
import { elsewhere } from "@utopia/util/elsewhere";
import { theme } from "@utopia/theme/theme";

/** A picture, sound or attachment, or, when its file stayed with somebody else in a shared app, one sentence that says so. */
export const orElsewhere = (Shown: ComponentRenderer): ComponentRenderer => (p) => {
  const url = p.node.string(p.def.url), [said, setSaid] = useState({ url: "", note: "" });
  useEffect(() => {
    let on = true;
    void elsewhere.note(url)?.then((note) => { if (on) setSaid({ url, note }); });
    return () => { on = false; };
  }, [url]);
  if (said.url !== url || !said.note) return <Shown {...p} />;
  return <Text style={[{ color: theme.color.muted, fontSize: theme.size.sm }, p.node.style]} {...p.node.a11y}>{tw(said.note)}</Text>;
};
