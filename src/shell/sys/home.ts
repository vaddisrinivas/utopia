import app from "../../../apps/system/home.utopia.json";
import { appColor, theme } from "../../renderer/theme";
import { native } from "../../../packages/device/device";
import { HOMES, bigWidgets, folderCover, folders, gridSize, homeBackground, homeStyle, setFolderCover, setHomeCustom, showLabels, type HomeCustom, type HomeStyle } from "../../../packages/device/home";
import { t } from "../strings";
import type { Sys } from "./kit";

import { w } from "../strings/localize";
const ONOFF = () => [[w("On"), true], [w("Off"), false]] as const;
const onOff = (now: boolean) => ONOFF().map(([label, v]) => ({ label, v, on: now === v }));
/** A photo from the camera or library; nothing when cancelled or photos aren't allowed. */
const photo = () => native("pickImage", { camera: true }, "utopia").then((u) => (typeof u === "string" && u ? u : null), () => null);

/** Settings › Home screen: which of the three homes you see, and how the home grid looks (U4). */
export const home: Sys = {
  app,
  state: () => {
    const bg = homeBackground();
    return {
      styles: (Object.entries(HOMES) as [HomeStyle, string][]).map(([v, label]) => ({ v, label: w(label), on: homeStyle() === v, about: t(`home.${v}`) })),
      sizes: (["small", "medium", "large"] as const).map((v) => ({ v, label: w(v[0].toUpperCase() + v.slice(1)), on: gridSize() === v })),
      labels: onOff(showLabels()),
      big: onOff(bigWidgets()),
      noBg: !bg,
      none: bg ? theme.color.muted : theme.color.accent, // the no-background tile, lit when it's the one in use
      swatches: theme.color.series.map((v) => ({ v, fill: appColor(v), on: bg?.color === v })),
      image: !!bg?.image,
      bg: bg ? [{}] : [],
      covers: folders().length ? [{}] : [],
      folders: folders().map((f) => ({ id: f.id, name: f.name, has: !!folderCover(f.id), clear: folderCover(f.id) ? [{ id: f.id }] : [] })),
    };
  },
  ops: {
    style: (a) => globalThis.localStorage.setItem("utopia:home", String(a.v)),
    set: (a) => setHomeCustom(a as Partial<HomeCustom>),
    noBg: () => setHomeCustom({ bg: undefined }),
    image: async () => { const image = await photo(); if (image) setHomeCustom({ bg: { image } }); },
    cover: async (a) => { const uri = await photo(); if (uri) setFolderCover(String(a.id), uri); },
    noCover: (a) => setFolderCover(String(a.id)),
  },
};
