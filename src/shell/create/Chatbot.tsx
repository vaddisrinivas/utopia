import * as Clipboard from "expo-clipboard";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { AppView } from "../../renderer/AppView";
import { theme } from "../../renderer/theme";
import { Banner, Btn, Field, H, Muted, toast } from "../../renderer/ui";
import type { UtopiaPackage } from "../../utopia/package";
import { AppRuntime } from "../../utopia/runtime";
import { fixRequest, parseReply, promptText, type Parsed } from "./reply";

const { color: c, round: r } = theme;
const copy = async (text: string, said: string) => { await Clipboard.setStringAsync(text); toast(said); };

/** Make an app with any chatbot, no key and no network: copy the prompt, paste the reply, fix by hand, install. */
export function Chatbot({ base, onInstall }: { base?: UtopiaPackage; onInstall: (p: UtopiaPackage) => void }) {
  const [idea, setIdea] = useState("");
  const [reply, setReply] = useState("");
  const [got, setGot] = useState<Parsed>();
  const pkg = got?.pkg;
  const preview = useMemo(() => pkg && new AppRuntime(pkg, undefined, { save: () => undefined, toast: () => undefined }), [pkg]);
  const list = (items: string[]) => items.map((p, i) => <Muted key={i}>{`• ${p}`}</Muted>);
  const fix = (kind: "default" | "ghost") => <Btn icon="content-copy" label="Copy fix request" kind={kind} onPress={() => void copy(fixRequest(got!), "Fix request copied. Paste it back to the chatbot.")} />;

  return (
    <View style={{ gap: theme.space(3) }}>
      <H>{base ? `What should change in ${base.name}?` : "What should it do?"}</H>
      <Muted>No key needed: copy the prompt, paste it into any chatbot, then paste its reply here.</Muted>
      <Field aria-label="Your idea" value={idea} onChangeText={setIdea} multiline placeholder={base ? "“add a weekly chart”, “make it green”…" : "Describe the app"} />
      <Btn icon="content-copy" label="Copy prompt" kind="primary" disabled={!idea.trim()} onPress={() => void copy(promptText(idea, base), "Prompt copied. Paste it into a chatbot.")} />
      <Field aria-label="The chatbot's reply" value={reply} onChangeText={(t) => (setReply(t), setGot(undefined))} multiline placeholder="Paste the chatbot's reply here" style={{ minHeight: 120 }} />
      <Btn icon="check" label="Check reply" disabled={!reply.trim()} onPress={() => setGot(parseReply(reply))} />
      {got?.message ? <Banner>{got.message}</Banner> : null}
      {got?.errors.length ? (
        <>
          <Banner>{`The app can't be installed yet. ${got.errors.length === 1 ? "One problem" : `${got.errors.length} problems`}:`}</Banner>
          {list(got.errors)}
          {fix("default")}
        </>
      ) : null}
      {pkg && got.warnings.length ? (
        <>
          <Muted>It works, but worth a look:</Muted>
          {list(got.warnings)}
          {fix("ghost")}
        </>
      ) : null}
      {pkg && preview ? (
        <>
          <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: r.lg, overflow: "hidden", height: 520 }}>
            <AppView key={pkg.utopia.id + reply.length} runtime={preview} />
          </View>
          <Btn icon="download-done" label={`Install ${pkg.name}`} kind="primary" onPress={() => onInstall(pkg)} />
        </>
      ) : null}
    </View>
  );
}
