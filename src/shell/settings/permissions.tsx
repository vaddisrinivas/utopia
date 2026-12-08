import { useReducer } from "react";
import { Switch, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Muted, Row } from "../../renderer/ui";
import { NAME, perms, switchable, usedThisWeek } from "../../utopia/perms";
import type { Permission } from "../../utopia/package";

const c = theme.color;

/** One switch per permission the app's device calls need (off: those calls are refused), and what it used this week. */
export function Permissions({ id, name, permissions }: { id: string; name: string; permissions: string[] }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const list = switchable(permissions);
  if (!list.length) return null;
  const used = usedThisWeek(id);
  return (
    <View style={{ gap: theme.space(1) }}>
      {list.map((p) => {
        const on = !perms.isDenied(id, p), what = NAME[p as Permission] ?? p;
        return <Row key={p} title={`Can use ${what}`} right={<Switch value={on} onValueChange={(v) => (perms.allow(id, p, v), redraw())} accessibilityLabel={`${name} can use ${what}`} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />;
      })}
      {used ? <Muted>{used}</Muted> : null}
    </View>
  );
}
