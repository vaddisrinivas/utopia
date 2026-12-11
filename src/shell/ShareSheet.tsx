// App menu › Share data live (shared.ts): start sharing on a relay, show the link, see who can change what, add or remove someone, leave.
import { myRelay } from "../utopia/connectors";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Banner, Btn, Field, H, Muted, QRSheet, Row, Sheet, toast } from "../renderer/ui";
import { library } from "../utopia/device";
import { can, shareText, type Role } from "../utopia/shared";
import { fingerprint, keyOf } from "../utopia/sign";
import type { UtopiaPackage } from "../utopia/package";

const may = (r: Role) => (can(r, "manage") ? "owner: changes it and decides who's in" : can(r, "write") ? "editor: can change it" : "viewer: can only see it");

export function ShareSheet({ pkg, id, open, onClose }: { pkg: UtopiaPackage; id: string; open: boolean; onClose: () => void }) {
  const [relay, setRelay] = useState(myRelay()), [name, setName] = useState(""), [err, setErr] = useState(""), [qr, setQr] = useState(""), [, redraw] = useState(0);
  const c = library.shareOf(id), base = library.sharedBase(id), members = Object.entries(base.members ?? {}), asks = Object.entries(c?.role === "owner" ? library.shareAsks(id) : {});
  const run = (f: () => Promise<unknown>, said: string) => void f().then(() => (setErr(""), redraw((n) => n + 1), toast(said))).catch((e: Error) => setErr(e.message));
  const copy = (text: string) => void Clipboard.setStringAsync(text).then(() => toast("Link copied: only send it to people you share with"));
  const owner = c?.role === "owner", added = !!c && (owner || !!base.members?.[c.me]);
  return (
    <Sheet open={open} onClose={() => (setErr(""), onClose())} panel>
      <QRSheet title={`Join ${pkg.name}`} text={qr} onClose={() => setQr("")} />
      <H>{`Share ${pkg.name}'s data`}</H>
      {err ? <Banner>{err}</Banner> : null}
      {!c ? (
        <>
          <Muted>{"Everyone with the link sees this app's data, live, through your relay; only people you add as editors can change it. It's encrypted with the link's code; the relay sees only ciphertext."}</Muted>
          <Field value={relay} onChangeText={setRelay} autoCapitalize="none" placeholder="Relay URL, e.g. http://your-pi:8787" accessibilityLabel="Relay URL" />
          <Field value={name} onChangeText={setName} placeholder="Your name, as the others see it (optional)" accessibilityLabel="Your name" />
          <Btn label="Start sharing" kind="primary" disabled={!relay.trim()} onPress={() => run(() => library.share(id, relay, name), `${pkg.name} is shared`)} />
        </>
      ) : (
        <>
          <Muted>{owner ? "You own this share. Anyone with the link sees its data; only editors you add can change it." : added ? `Your role: ${may(c.role)}.` : `Waiting for the owner to add this device (${fingerprint(keyOf(c.key))}). Until then you can only see it.`}</Muted>
          <Row>
            <Btn icon="qr-code-2" label="QR" kind="ghost" onPress={() => setQr(shareText(c))} />
            <Btn icon="link" label="Copy link" kind="ghost" onPress={() => copy(shareText(c))} />
            <Btn icon="sync" label="Sync now" kind="ghost" onPress={() => run(() => library.syncShared(id), "Synced")} />
          </Row>
          {asks.map(([m, a]) => (
            <Row key={m} title={`${a.name ? `${a.name} · ` : ""}Device ${fingerprint(a.key)} asks to join`} sub="Check the code on their screen matches"
              right={<Row><Btn label="Editor" small onPress={() => run(() => library.admit(id, m, "editor"), "Added as an editor")} /><Btn label="Viewer" small onPress={() => run(() => library.admit(id, m, "viewer"), "Added as a viewer")} /></Row>} />
          ))}
          {members.map(([m, { role, key, name }]) => (
            <Row key={m} title={m === c.me ? "This device" : `${name ? `${name} · ` : ""}Device ${fingerprint(key)}`} sub={may(role)}
              right={owner && m !== c.me ? (
                <Row>
                  <Btn label={role === "editor" ? "Make viewer" : "Make editor"} small kind="ghost" onPress={() => run(() => library.admit(id, m, role === "editor" ? "viewer" : "editor"), "Role changed")} />
                  <Btn label="Remove" kind="danger" small onPress={() => run(() => library.removeMember(id, [m]), "Removed. The others move to a new code on their own")} />
                </Row>
              ) : undefined} />
          ))}
          <Btn label={owner ? "Stop sharing" : "Leave"} kind="danger" onPress={() => run(() => library.leave(id), `${pkg.name} isn't shared now; its data stays here`)} />
        </>
      )}
    </Sheet>
  );
}
