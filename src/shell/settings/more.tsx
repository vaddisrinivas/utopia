import { useState, type ReactNode } from "react";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Row } from "../../renderer/ui";
import { t } from "../strings";

/** A "More" row over a panel's rare or advanced options: closed until tapped, so the panel stays short. Search finds them by the section's keywords (catalog.ts). */
export function More({ children, open: was = false }: { children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(was);
  return (
    <>
      <Row left={glyph(open ? "expand-less" : "expand-more", 22, theme.color.muted)} title={t("settings.more")} onPress={() => setOpen(!open)} expanded={open} accessibilityLabel={t("settings.more")} />
      {open ? children : null}
    </>
  );
}
