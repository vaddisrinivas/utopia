import { sceneProblems, srcOk } from "@utopia/blocks/scene3d";
import { defineCapability } from "../types";

export default defineCapability({
  name: "thumb3d",
  order: 32,
  components: {
    Thumb3D: {
      doc: "A 3D item as a picture, like an Image: the model's first frame is drawn once, off screen, and cached, so a list row can show one with no live canvas. `src` is a glb or gltf from the app or a declared host (25 MB at most), or `nodes` the way Scene3D takes them; `width` and `height` (default 96); `environment`, `background`, `camera` ({position, target}); `label` for screen readers. On phones it shows a placeholder cube until a thumbnail can be drawn there.",
      prompt: "Thumb3D(src (.glb/.gltf) or nodes, width, height, environment, camera, label) a 3D model as a still picture for list rows; models from the app or utopia.hosts; a placeholder on phones.",
      after: "Plot3D",
      canvas: true,
      check: (def, { at, meta }) => {
        const hosts = Array.isArray(meta.hosts) ? meta.hosts : [], id = at.split(" component ")[1], src = def.src;
        if (src === undefined && def.nodes === undefined) return [`Thumb3D ${id}: needs "src" (a .glb or .gltf file) or "nodes" (as Scene3D takes them)`];
        if (typeof src === "string") return !srcOk(src, hosts) ? [`Thumb3D ${id}: model ${src.slice(0, 60)} isn't in this app's hosts; add its host to utopia.hosts (with permission "web") or bundle the file`] : /\.(glb|gltf)(\?.*)?$/i.test(src) || /^(data|blob):/i.test(src) ? [] : [`Thumb3D ${id}: model must be a .glb or .gltf file`];
        return def.nodes === undefined ? [] : sceneProblems({ ...def, id }, hosts).map((m) => m.replace(/^Scene3D/, "Thumb3D"));
      },
    },
  },
  renderer: { from: "packages/kit/capabilities/thumb3d/renderer", export: "THUMB3D" },
  skill: "skill.md",
  when: "thumbnails?|gallery|3\\s?d (list|catalog)",
  fallback: "Thumb3D draws on the web; on phones it shows a placeholder cube",
  targets: {},
});
