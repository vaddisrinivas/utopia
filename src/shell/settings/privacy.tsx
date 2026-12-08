import { useReducer } from "react";
import { View } from "react-native";
import { theme } from "../../renderer/theme";
import { Btn, Icon, Muted, Row, Section, toast, useAsk } from "../../renderer/ui";
import { allowApp, appPrivacy, appsFor, connCalls, forgetCalls } from "../../utopia/connectors";
import { library } from "../../utopia/device";
import { perms } from "../../utopia/perms";
import { Permissions } from "./permissions";
import type { SectionProps } from "./index";

const s = theme.space;

const host = (relay: string) => { try { return new URL(relay).host; } catch { return relay; } };
const when = (at: number) => new Date(at).toLocaleString();

/** Per app: what it read, the outside services it called, and who it shared with — each with a way to revoke. */
export function Privacy({ say }: SectionProps) {
  const [, redraw] = useReducer((n: number) => n + 1, 0), [asking, ask] = useAsk();
  const act = (fn: () => void) => (fn(), redraw());
  const apps = library.all();
  const log = connCalls();
  return (
    <Section title="Privacy">
      {asking}
      <Muted>What each app read, which outside services it called, and who it shares with. Everything here stays on this device.</Muted>
      {apps.length ? null : <Muted>No apps installed.</Muted>}
      {apps.map((a) => {
        const id = a.utopia.id;
        const share = library.shareOf(id);
        const p = appPrivacy(id, perms.week(id), log, share ? { role: share.role, relay: share.relay, members: Object.keys(library.sharedBase(id).members ?? {}).length } : null);
        const calls = p.calls.slice(0, 8);
        return (
          <View key={id} style={{ gap: s(2) }}>
            <Row left={<Icon icon={a.utopia.icon} color={a.utopia.color} size={36} />} title={a.name} sub={`${(a.utopia.permissions ?? []).join(" · ") || "no permissions"}`} />
            <Permissions id={id} name={a.name} permissions={a.utopia.permissions ?? []} />
            {calls.length ? (
              <>
                <Muted>Called {p.accounts.join(", ")}</Muted>
                {calls.map((c, i) => <Row key={`${c.at}${i}`} title={`${c.account} · ${c.op}`} sub={`${c.ok ? "ok" : "failed"} · ${when(c.at)}`} />)}
                {p.accounts.map((key) => appsFor(key).includes(id) ? <Row key={`rev${key}`}><Btn small label={`Stop ${a.name} using ${key}`} kind="ghost" onPress={() => act(() => (allowApp(key, id, false), say(`${a.name} can't use ${key}`)))} /></Row> : null)}
              </>
            ) : <Muted>No connector or MCP calls.</Muted>}
            {p.share ? (
              <Row title={`Shared with ${p.share.members} ${p.share.members === 1 ? "person" : "people"}`} sub={`you are ${p.share.role} · via ${host(p.share.relay)}`} right={<Btn small label={p.share.role === "owner" ? "Stop sharing" : "Leave"} kind="danger" onPress={() => ask({ title: p.share!.role === "owner" ? `Stop sharing ${a.name}?` : `Leave ${a.name}'s share?`, note: "Its data stays on this device.", yes: p.share!.role === "owner" ? "Stop sharing" : "Leave", onYes: () => void library.leave(id).then(() => (say(`${a.name} isn't shared now`), redraw())) })} />} />
            ) : null}
            <Row><Btn small label="Clear this app's call log" kind="ghost" onPress={() => act(() => (forgetCalls(id), say("Call log cleared")))} /></Row>
          </View>
        );
      })}
      {log.length ? <Row><Btn label="Clear all call logs" kind="ghost" onPress={() => act(() => (forgetCalls(), toast("Call logs cleared")))} /></Row> : null}
    </Section>
  );
}
