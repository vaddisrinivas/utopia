import { sceneProblems } from "@utopia/blocks/scene3d";
import type { Device } from "@utopia/spec/src/format";
import { defineCapability } from "../types";

export default defineCapability({
  name: "scene3d",
  order: 30,
  components: {
    Scene3D: {
      doc: "3D as data (three.js on WebGPU, WebGL2 on the web), the node format ARScene shares: metres, degrees, a number is a cube. `nodes` are `box`, `sphere`, `plane`, `cylinder` (each with `size`), `text` (`text`), `extrude` (`path`, an SVG path d), `model` (`src`: a glb or gltf from the app or a declared host, 25 MB at most) and `group` (`children`, nested); each has `position`, `rotation`, `scale`, a `material` ({preset: matte, plastic, metal, wood, rubber, gold, glass, emissive or wire, color (hex or theme name), metal, rough, opacity}), a glTF `animation` clip and an `onTap` action that gets `id`. `usdz` (on a model): the same model as an https USDZ file, for iPhone's system AR viewer. `viewInRoom: true` adds a View in your room button that opens the first model in iOS Quick Look (its `usdz`) or Android Scene Viewer (its glb), both from a declared host; `vr: true` adds an Enter VR button (WebXR, only where the browser has it) and a phone Cardboard split screen with head look, and turns auto-rotate off in VR. Also `width`, `height`, `background`, a `camera` ({kind: orbit, fixed or first, position, target, fov}), an `environment` (studio, day, sunset, night, none), `lights` (intensity 1000 is ordinary) and `autoRotate` (still under reduced motion). No shaders, no scripts.",
      prompt: "Scene3D(nodes: [{id, kind: box|sphere|plane|cylinder|text|extrude|model|group, size (metres), position, rotation, scale, material: {preset|color}, children, onTap}], camera, environment, lights, width, height, vr, viewInRoom) 3D as data (three.js); models from the app or utopia.hosts (read the developer skill's 3D section).",
      after: "ARScene",
      canvas: true,
      check: (def, { at, meta }) => sceneProblems({ ...def, id: at.split(" component ")[1] }, Array.isArray(meta.hosts) ? meta.hosts : []), // nodes, model sources and sizes, each problem with its fix
    },
  },
  // its renderer is in packages/kit/components/draw.tsx with the other drawing blocks, which the catalog already spreads
  skill: "skill.md",
  when: "\\b(3\\s?d|three.?d|solar system|planets?|VR|virtual reality|headset|cardboard|glb|gltf)\\b",
  fallback: "3D needs WebGL2 or WebGPU; without it the scene shows a one-line note instead. \"View in your room\" needs an iPhone (AR Quick Look), or Android Chrome with Google Play Services for AR (the phone app or the web); Mac and Windows say so; VR needs a headset browser with WebXR, or a phone for the cardboard split screen",
  // a scene works on a headset too unless it says `vr: false` (the headset joins the app's devices, and gets the immersive button by default); everything else is as before
  targets: (def) => ({ input: ["touch"], ...(def.vr !== false ? { devices: ["phone", "tablet", "desktop", "web", "headset"] as Device[] } : {}) }),
});
