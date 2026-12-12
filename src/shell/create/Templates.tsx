import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Btn, Card, H, Muted, Row } from "../../renderer/ui";
import { theme } from "../../renderer/theme";
import { PRESET_BASE, catalog } from "../../utopia/bundled";
import { library, type Listing } from "../../utopia/device";
import { byFamily } from "../../utopia/families";
import { AppIcon } from "../AppIcon";
import { nm, w } from "../strings/localize";
import { pick } from "../Ways";

/**
 * "Start from a template": pick a family, then one of its ready apps (or start blank). A template is the catalog's app itself, never a copy:
 * apps that have other ways (a base and its presets) come first. "Change it with AI" opens Create on that app, so the maker starts from it.
 */
export function Templates({ onBlank }: { onBlank: () => void }) {
  const [all, setAll] = useState<Listing[]>([]), [family, setFamily] = useState("");
  useEffect(() => void catalog().then(setAll), []);
  const groups = byFamily(all), group = groups.find((g) => g.family.id === family);
  const rank = (p: Listing) => (PRESET_BASE[p.utopia.id] || Object.values(PRESET_BASE).includes(p.utopia.id) ? 0 : 1);
  const withAI = async (p: Listing) => {
    if (!library.get(p.utopia.id)) library.install(await library.fetchApp(p));
    router.replace({ pathname: "/create", params: { base: p.utopia.id } });
  };
  return (
    <>
      <H>{w("Start from a template")}</H>
      {!group ? (
        <>
          <Muted>{w("Pick what it is for. You get a ready app, not a copy.")}</Muted>
          {groups.map(({ family: f, apps }) => <Btn key={f.id} icon={f.icon} label={`${w(f.label)} · ${apps.length}`} onPress={() => setFamily(f.id)} />)}
          <Btn label={w("Start blank")} kind="ghost" onPress={onBlank} />
        </>
      ) : (
        <>
          <Btn icon="arrow-back" label={w("All families")} kind="ghost" small onPress={() => setFamily("")} />
          <Muted>{w(group.family.label)}</Muted>
          {[...group.apps].sort((a, b) => rank(a) - rank(b)).slice(0, 40).map((p) => (
            <Card key={p.utopia.id} style={{ gap: theme.space(2) }}>
              <Row left={<AppIcon app={p as never} size={40} />} title={nm(p)} sub={p.description ? w(p.description) : undefined} />
                  <Btn small kind="primary" label={library.get(p.utopia.id) ? w("Open") : w("Get")} onPress={() => void pick(p)} />
              <Btn small label={w("Change it with AI")} onPress={() => void withAI(p)} />
            </Card>
          ))}
        </>
      )}
    </>
  );
}
