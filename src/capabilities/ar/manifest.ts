import { arProblems, srcOk } from "../../utopia/scene3d";
import { defineCapability } from "../types";

export default defineCapability({
  name: "ar",
  order: 20,
  components: {
    ARScene: {
      doc: 'Augmented reality on a phone with ARKit or ARCore (permission `ar`; elsewhere a one-line note). `nodes` are {id, kind: box|sphere|plane|cylinder|text|model, size (metres), text, src (.glb or .gltf from the app or `hosts`, 25 MB at most), position, rotation, scale, material {preset|color|metal|rough|opacity}, animation, anchor: "plane" or "image:<id>", onTap}; `planes` is horizontal, vertical or both; `images` [{id, src, width}] are pictures to track; `lights`; `gestures: false` turns off move, rotate and pinch. Tap a detected plane to place the "plane" nodes there; the "image" ones appear on their picture.',
      prompt: 'ARScene(nodes: [{id, kind: box|sphere|plane|cylinder|text|model, size (metres), src (.glb/.gltf), position, rotation, scale, material: {preset|color|metal|rough|opacity}, anchor: "plane"|"image:<id>", onTap}], images: [{id, src, width}], planes, height) camera AR on phones; needs permission ar; models from the app or utopia.hosts (skill: ARScene);',
      after: "Rive",
      canvas: true,
      permission: "ar",
      check: (def, { meta }) => arProblems(def, meta),
    },
  },
  renderer: { from: "src/renderer/ar", export: "AR" },
  permissions: { ar: { name: "the camera for augmented reality", why: "Camera for augmented reality" } },
  screenNatives: ["arStart"],
  gate: (meta, kind, args) => { // models the AR scene loads: the app's own files, or https on a declared host
    if (kind !== "arStart") return null;
    const models = (args as { models?: unknown } | null)?.models;
    const bad = (Array.isArray(models) ? models.map(String) : []).find((m) => !srcOk(m, meta.hosts ?? []));
    return bad ? `can't load ${bad.slice(0, 60)}: not in its hosts` : null;
  },
  build: { key: "ar", plugins: ["@reactvision/react-viro", "./plugins/ar.js"], stub: ["@reactvision/react-viro"], perm: "ar" },
  skill: "skill.md",
  when: "\\bAR\\b|augmented|in (my|the) room|real size|furniture|fits? (on|against|in)",
  fallback: "AR needs a phone or tablet with ARKit or ARCore; here the scene shows a one-line note instead",
  targets: { devices: ["phone", "tablet"], input: ["touch"] },
});
