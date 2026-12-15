import { useState } from "react";
import { Field, Muted, Section } from "../../renderer/ui";
import { myName, setMyName } from "../../../packages/device/profile";
import { w } from "../strings/localize";
import type { SectionProps } from ".";

/** Settings › You: your name, once. Apps read it (read-only) and sharing uses it as the name the others see. */
export function You({ say }: SectionProps) {
  const [name, setName] = useState(myName());
  return (
    <Section title={w("Your name")}>
      <Field value={name} onChangeText={setName} onBlur={() => (setMyName(name), say(w("Saved")))} placeholder={w("Your name, as the others see it (optional)")} accessibilityLabel={w("Your name")} />
      <Muted>{w("Apps can read it but never change it, and sharing uses it as your name. It stays on this device.")}</Muted>
    </Section>
  );
}
