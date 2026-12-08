import { useState } from "react";
import { Pressable, View } from "react-native";
import { glyph } from "../../renderer/kit";
import { appColor, theme } from "../../renderer/theme";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import { native } from "../../utopia/device";
import {
  HOMES, bigWidgets, folderCover, folders, gridSize, homeBackground, homeStyle,
  setFolderCover, setHomeCustom, showLabels, type GridSize, type HomeStyle,
} from "../../utopia/home";
import { t } from "../strings";

const { color: c, round: r, space: s } = theme;
const SWATCHES = theme.color.series;
const SIZES: GridSize[] = ["small", "medium", "large"];

/** A round colour choice (or the "none" tile); a ring marks the one in use. */
const Swatch = ({ fill = c.raised, on, label, mark, onPress }: { fill?: string; on: boolean; label: string; mark?: boolean; onPress: () => void }) => (
  <Pressable role="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={onPress}
    style={{ width: 34, height: 34, borderRadius: r.pill, backgroundColor: fill, alignItems: "center", justifyContent: "center", borderWidth: on ? 3 : 1, borderColor: on ? c.accent : c.border }}>
    {mark ? glyph("block", 16, c.muted) : on ? glyph("check", 16, c.white) : null}
  </Pressable>
);

/** Which of the three home layouts you see, and how the home grid looks (U4). */
export function HomeScreen() {
  const [home, setHome] = useState(homeStyle());
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1); // the home grid redraws itself (onHome); this redraws these controls
  const pick = (h: HomeStyle) => (globalThis.localStorage.setItem("utopia:home", h), setHome(h));
  const bg = homeBackground();
  const pickImage = async (then: (uri: string) => void) => {
    try {
      const uri = await native("pickImage", { camera: true });
      if (typeof uri === "string" && uri) then(uri);
    } catch {
      /* cancelled, or photos not allowed */
    }
  };
  return (
    <>
      <Section title={t("home.title")}>
        <Row>
          {(Object.entries(HOMES) as [HomeStyle, string][]).map(([k, label]) => <Btn key={k} label={label} kind={home === k ? "primary" : "ghost"} onPress={() => pick(k)} />)}
        </Row>
        <Muted>{t(`home.${home}`)}</Muted>
      </Section>
      <Section title="Customize">
        <Row title="Grid size" />
        <Row>
          {SIZES.map((sz) => <Btn key={sz} label={sz[0].toUpperCase() + sz.slice(1)} kind={gridSize() === sz ? "primary" : "ghost"} onPress={() => (setHomeCustom({ size: sz }), refresh())} />)}
        </Row>
        <Row title="App names" />
        <Row>
          {([["On", true], ["Off", false]] as const).map(([label, on]) => <Btn key={label} label={label} kind={showLabels() === on ? "primary" : "ghost"} onPress={() => (setHomeCustom({ labels: on }), refresh())} />)}
        </Row>
        <Row title="Larger widget tiles" />
        <Row>
          {([["On", true], ["Off", false]] as const).map(([label, on]) => <Btn key={label} label={label} kind={bigWidgets() === on ? "primary" : "ghost"} onPress={() => (setHomeCustom({ bigWidgets: on }), refresh())} />)}
        </Row>
        <Row title="Background" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
          <Swatch label="No background" mark on={!bg} onPress={() => (setHomeCustom({ bg: undefined }), refresh())} />
          {SWATCHES.map((sw) => <Swatch key={sw} label={`Colour ${sw}`} fill={appColor(sw)} on={bg?.color === sw} onPress={() => (setHomeCustom({ bg: { color: sw } }), refresh())} />)}
        </View>
        <Row>
          <Btn small icon="image" label={bg?.image ? "Change image" : "Use an image"} onPress={() => void pickImage((image) => (setHomeCustom({ bg: { image } }), refresh()))} />
          {bg && <Btn small kind="ghost" label="Remove" onPress={() => (setHomeCustom({ bg: undefined }), refresh())} />}
        </Row>
        {folders().length > 0 && (
          <>
            <Row title="Folder covers" />
            {folders().map((f) => (
              <Row key={f.id} title={f.name} right={
                <View style={{ flexDirection: "row", gap: s(2) }}>
                  <Btn small kind="ghost" label={folderCover(f.id) ? "Change" : "Set"} onPress={() => void pickImage((uri) => (setFolderCover(f.id, uri), refresh()))} />
                  {folderCover(f.id) && <Btn small kind="ghost" label="Clear" onPress={() => (setFolderCover(f.id), refresh())} />}
                </View>
              } />
            ))}
          </>
        )}
        <Muted>Your home look stays on this device.</Muted>
      </Section>
    </>
  );
}
