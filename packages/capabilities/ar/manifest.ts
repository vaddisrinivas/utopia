import { arProblems, srcOk } from "@utopia/blocks/scene3d";
import { defineCapability } from "../types";

export default defineCapability({
  name: "ar",
  order: 20,
  components: {
    ARScene: {
      doc: 'Augmented reality: a Scene3D with View in your room on (permission `ar`): a full-screen native AR view in the iPhone, iPad and Android apps (ARKit and RealityKit, ARCore: surfaces found, placed at real size, pictures tracked, depth occlusion where the device has it), WebXR on Android Chrome and Quest, AR Quick Look in Safari on iPhone and iPad; elsewhere it stays a 3D view. `nodes` are {id, kind: box|sphere|plane|cylinder|text|model, size (metres), text, src (.glb or .gltf from the app or `hosts`, 25 MB at most), position, rotation, scale, material {preset|color|metal|rough|opacity}, animation, anchor: "plane" or "image:<id>", onTap}; `planes` is horizontal, vertical or both (default both); `lights`; `images` [{id, src, width in metres}] are tracked and `anchor: "image:<id>"` puts a node on one (native apps only; the web and Quick Look place everything on a surface); `gestures` (default true) lets the person drag, twist and pinch what they placed (native apps); the person taps a surface to place the scene, and `onTap` on a node runs in the native apps and in WebXR.',
      prompt: 'ARScene(nodes: [{id, kind: box|sphere|plane|cylinder|text|model, size (metres), src (.glb/.gltf), position, rotation, scale, material: {preset|color|metal|rough|opacity}, anchor: "plane"|"image:<id>", onTap}], images: [{id, src, width}], planes, height) AR in the app (ARKit, ARCore), WebXR or the system viewer; needs permission ar; models from the app or utopia.hosts (skill: ARScene);',
      after: "Rive",
      canvas: true,
      permission: "ar",
      check: (def, { meta }) => arProblems(def, meta),
    },
  },
  renderer: { from: "packages/kit/capabilities/ar/renderer", export: "AR" },
  permissions: { ar: { name: "the camera for augmented reality", why: "Camera for augmented reality" } },
  screenNatives: ["arStart"],
  gate: (meta, kind, args) => { // models the AR scene loads: the app's own files, or https on a declared host
    if (kind !== "arStart") return null;
    const models = (args as { models?: unknown } | null)?.models;
    const bad = (Array.isArray(models) ? models.map(String) : []).find((m) => !srcOk(m, meta.hosts ?? []));
    return bad ? `cannot load ${bad.slice(0, 60)}: not in its hosts` : null;
  },
  skill: "skill.md",
  when: "\\bAR\\b|augmented|in (my|the) room|real size|furniture|fits? (on|against|in)",
  fallback: "AR needs the iPhone, iPad or Android app (on a phone that supports AR), Android Chrome or a headset (WebXR), or Safari on an iPhone or iPad (AR Quick Look); elsewhere the scene shows in 3D without the AR button",
  targets: { devices: ["phone", "tablet", "desktop", "web", "headset"], input: ["touch"] },
});
