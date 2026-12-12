import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Btn, Card, H, Muted, Row, Sheet, toast } from "../renderer/ui";
import { PRESET_BASE, catalog } from "../utopia/bundled";
import { library, type Listing } from "../utopia/device";
import { waysOf } from "../utopia/families";
import { AppIcon } from "./AppIcon";
import { nm, w } from "./strings/localize";

/** The other ways to use an app: its base and presets, from the catalog (empty until it loads, and for an app with none). */
export const useWays = (id: string): Listing[] => {
  const [all, setAll] = useState<Listing[]>([]);
  useEffect(() => void catalog().then(setAll), []);
  return waysOf(id, all, PRESET_BASE ?? {}); // a catalog without presets (a test, a stripped build) has none
};

/** Opens (and first gets) one of the ways: the app itself, with the catalog's own file, so its data and links are the ones it always had. */
export const pick = async (p: Listing) => {
  try {
    if (!library.get(p.utopia.id)) library.install(await library.fetchApp(p));
    router.push({ pathname: "/app/[id]", params: { id: p.utopia.id } });
  } catch (e) {
    toast(w("Couldn't get {name}: {p2}", { name: nm(p), p2: String((e as Error).message).split("\n")[0] }));
  }
};

/** "Other ways to use this": each way with its one-line example; picking one gets it (or opens it if you have it). */
export function Ways({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const ways = useWays(id);
  return (
    <Sheet open={open} onClose={onClose} panel>
      <H>{w("Other ways to use this")}</H>
      {ways.map((p) => (
        <Card key={p.utopia.id}>
          <Row left={<AppIcon app={p as never} size={40} />} title={nm(p)} sub={p.description ? w(p.description) : undefined} right={<Btn small kind={library.get(p.utopia.id) ? "default" : "primary"} label={library.get(p.utopia.id) ? w("Open") : w("Get")} onPress={() => (onClose(), void pick(p))} />} />
        </Card>
      ))}
      {!ways.length && <Muted>{w("This app has no other ways yet.")}</Muted>}
    </Sheet>
  );
}
