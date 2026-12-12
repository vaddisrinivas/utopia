// App settings › People (ADR 0029, was the share sheet; shared.ts): start sharing on a relay, show the link and QR, see who can change what, approve a join, remove someone, leave or stop, sync now.
import { myRelay } from "../utopia/connectors";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Banner, Btn, Field, Muted, QRSheet, Row, toast } from "../renderer/ui";
import { library } from "../utopia/device";
import { can, shareText, type Role } from "../utopia/shared";
import { fingerprint, keyOf } from "../utopia/sign";
import type { UtopiaPackage } from "../utopia/package";

import { w } from "./strings/localize";
const may = (r: Role) => (can(r, "manage") ? w("owner: changes it and decides who's in") : can(r, "write") ? w("editor: can change it") : w("viewer: can only see it"));

export function People({ pkg, id, onChange }: { pkg: UtopiaPackage; id: string; onChange?: () => void }) {
  const [relay, setRelay] = useState(myRelay()), [name, setName] = useState(""), [err, setErr] = useState(""), [qr, setQr] = useState(""), [, redraw] = useState(0);
  const c = library.shareOf(id), base = library.sharedBase(id), members = Object.entries(base.members ?? {}), asks = Object.entries(c?.role === "owner" ? library.shareAsks(id) : {});
  const run = (f: () => Promise<unknown>, said: string) => void f().then(() => (setErr(""), redraw((n) => n + 1), onChange?.(), toast(said))).catch((e: Error) => setErr(e.message));
  const copy = (text: string) => void Clipboard.setStringAsync(text).then(() => toast(w("Link copied: only send it to people you share with")));
  const owner = c?.role === "owner", added = !!c && (owner || !!base.members?.[c.me]);
  return (
    <>
      <QRSheet title={w("Join {name}", { name: pkg.name })} text={qr} onClose={() => setQr("")} />
      {err ? <Banner>{err}</Banner> : null}
      {!c ? (
        <>
          <Row title={w("Only you")} sub={w("Everyone with the link sees this app's data, live, through your relay; only people you add as editors can change it. It's encrypted with the link's code; the relay sees only ciphertext.")} />
          <Field value={relay} onChangeText={setRelay} autoCapitalize="none" placeholder={w("Relay URL, e.g. http://your-pi:8787")} accessibilityLabel={w("Relay URL")} />
          <Field value={name} onChangeText={setName} placeholder={w("Your name, as the others see it (optional)")} accessibilityLabel={w("Your name")} />
          <Btn label={w("Start sharing")} kind="primary" disabled={!relay.trim()} onPress={() => run(() => library.share(id, relay, name), w("{name} is shared", { name: pkg.name }))} />
        </>
      ) : (
        <>
          <Muted>{owner ? w("You own this share. Anyone with the link sees its data; only editors you add can change it.") : added ? w("Your role: {p1}.", { p1: may(c.role) }) : w("Waiting for the owner to add this device ({p1}). Until then you can only see it.", { p1: fingerprint(keyOf(c.key)) })}</Muted>
          <Row>
            <Btn icon="qr-code-2" label="QR" kind="ghost" onPress={() => setQr(shareText(c))} />
            <Btn icon="link" label={w("Copy link")} kind="ghost" onPress={() => copy(shareText(c))} />
            <Btn icon="sync" label={w("Sync now")} kind="ghost" onPress={() => run(() => library.syncShared(id), w("Synced"))} />
          </Row>
          {asks.map(([m, a]) => (
            <Row key={m} title={`${a.name ? `${a.name} · ` : ""}${w("Device {code} asks to join", { code: fingerprint(a.key) })}`} sub={w("Check the code on their screen matches")}
              right={<Row><Btn label={w("Editor")} small onPress={() => run(() => library.admit(id, m, "editor"), w("Added as an editor"))} /><Btn label={w("Viewer")} small onPress={() => run(() => library.admit(id, m, "viewer"), w("Added as a viewer"))} /></Row>} />
          ))}
          {members.map(([m, { role, key, name }]) => (
            <Row key={m} title={m === c.me ? w("This device") : `${name ? `${name} · ` : ""}Device ${fingerprint(key)}`} sub={may(role)}
              right={owner && m !== c.me ? (
                <Row>
                  <Btn label={role === "editor" ? w("Make viewer") : w("Make editor")} small kind="ghost" onPress={() => run(() => library.admit(id, m, role === "editor" ? "viewer" : "editor"), w("Role changed"))} />
                  <Btn label={w("Remove")} kind="danger" small onPress={() => run(() => library.removeMember(id, [m]), w("Removed. The others move to a new code on their own"))} />
                </Row>
              ) : undefined} />
          ))}
          <Btn label={owner ? w("Stop sharing") : w("Leave")} kind="danger" onPress={() => run(() => library.leave(id), w("{name} isn't shared now; its data stays here", { name: pkg.name }))} />
        </>
      )}
    </>
  );
}
