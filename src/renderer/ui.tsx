import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Modal, Platform, Pressable, Text, TextInput, View, type TextInputProps } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { qrFrames } from "../utopia/qr";
import { glyph } from "./kit";
import { theme } from "./theme";

/** The shell's own tiny kit (apps themselves render through A2UI). */
const c = theme.color;

/** A pill button: optional Material icon (e.g. "settings") and/or label. */
export const Btn = ({ label = "", icon, onPress, kind = "default", disabled }: { label?: string; icon?: string; onPress: () => void; kind?: "primary" | "default" | "ghost" | "danger"; disabled?: boolean }) => {
  const color = kind === "primary" ? c.accentText : kind === "danger" ? c.danger : c.text;
  return (
  <Pressable
    role="button"
    onPress={onPress}
    disabled={disabled}
    accessibilityLabel={label || icon}
    style={({ pressed }) => ({
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 999,
      backgroundColor: kind === "primary" ? c.accent : kind === "ghost" ? "transparent" : c.raised,
      borderWidth: kind === "ghost" ? 1 : 0,
      borderColor: c.border,
    })}
  >
    {icon ? glyph(icon, 18, color) : null}
    {label ? <Text style={{ color, fontWeight: "600", textAlign: "center" }}>{label}</Text> : null}
  </Pressable>
  );
};

/** A button in a screen's header (the web header has no side margins of its own). */
export const HeadBtn = (p: Parameters<typeof Btn>[0]) => <View style={{ marginHorizontal: Platform.OS === "web" ? 12 : 0 }}><Btn kind="ghost" {...p} /></View>;

export const Field = (p: TextInputProps) => (
  <TextInput
    placeholderTextColor={c.muted}
    {...p}
    style={[{ color: c.text, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, fontSize: 16 }, p.style]}
  />
);

export const H = ({ children, size = 22 }: { children: ReactNode; size?: number }) => <Text style={{ color: c.text, fontSize: size, fontWeight: "700" }}>{children}</Text>;
export const Muted = ({ children }: { children: ReactNode }) => <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>{children}</Text>;

export const Icon = ({ icon, color, size = 56 }: { icon?: string; color?: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: color ?? c.raised, alignItems: "center", justifyContent: "center" }}>
    <Text style={{ fontSize: size * 0.5 }}>{icon ?? "✨"}</Text>
  </View>
);

export function useToast(): [ReactNode, (m: string) => void] {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <View pointerEvents="none" style={{ position: "absolute", bottom: 32, left: 0, right: 0, alignItems: "center" }}>
      <Text role="alert" style={{ backgroundColor: c.text, color: c.bg, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, overflow: "hidden", fontWeight: "600" }}>{msg}</Text>
    </View>
  ) : null;
  return [node, setMsg];
}

export const page = { padding: 20, gap: 16, maxWidth: 760, width: "100%", alignSelf: "center" } as const;

/** Shows any text as QR: one code, or a loop of codes the Utopia scanner stitches back together. */
export const QRSheet = ({ text, title, onClose }: { text: string; title: string; onClose: () => void }) => {
  const frames = useMemo(() => (text ? qrFrames(text) : []), [text]), [i, setI] = useState(0);
  useEffect(() => {
    setI(0);
    if (frames.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % frames.length), 300);
    return () => clearInterval(t);
  }, [frames]);
  return (
    <Modal transparent visible={!!text} animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.8)", alignItems: "center", justifyContent: "center", gap: 14, padding: 24 }}>
        <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{title}</Text>
        <View style={{ backgroundColor: "#fff", padding: 16, borderRadius: 20 }}>{frames[i] ? <QRCode value={frames[i]} size={270} ecl="L" /> : null}</View>
        <Text style={{ color: "#ccc", textAlign: "center" }}>{frames.length > 1 ? `${frames.length} codes in a loop: scan with Utopia (top-right ⌗ on home) and hold steady.` : "Scan with Utopia or any camera."} Tap to close.</Text>
      </Pressable>
    </Modal>
  );
};
