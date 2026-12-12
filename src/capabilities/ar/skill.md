## AR (ARScene: camera AR on phones)

`ARScene` puts nodes in the real room. It needs `"ar"` in `utopia.permissions` (the consent screen says it uses the camera). Phones with ARKit or ARCore only; on the web, Mac and Windows it shows a one-line note, so keep the rest of the screen useful.

Props: `nodes`, `images`, `lights`, `planes` (`horizontal`, `vertical`, `both`; default both), `gestures` (default true: drag moves, pinch scales, twist rotates), `height`. Any of them may be `{"@path": ...}`.

- Node: `{id, kind: box|sphere|plane|cylinder|text|model, size, text, src, position, rotation, scale, material, animation, anchor, onTap}`. Sizes and positions are metres (real size: a 0.9 m wide sofa is `"size": [0.9, 0.8, 0.9]`), rotation is degrees. `size` as one number is a cube. `material`: `{preset: plastic|metal|wood|rubber|gold|glass}` or `{color, metal, rough, opacity}`. `onTap` is an action; it gets `/$event/id`.
- `model` needs `src`: a `.glb` or `.gltf` file the app holds, or https on a host in `utopia.hosts` (then permission `web` too). 25 MB at most. No scripts, no shaders. `animation` names a clip in the file.
- `anchor`: `"plane"` (default; shown where the person taps a detected plane) or `"image:<id>"` (shown on that picture). `position` is relative to the anchor.
- `images`: `[{id, src, width}]` pictures to track; `width` is the real printed width in metres. `src` is a file the app holds or a declared host.

Tap-to-place furniture at real size:

```jsonc
{ "id": "ar", "component": "ARScene", "height": 420, "planes": "horizontal",
  "nodes": [{ "id": "sofa", "kind": "model", "src": "https://models.example.com/sofa.glb", "size": [2, 0.9, 0.95], "onTap": { "event": { "name": "picked" } } }] }
```
with `"permissions": ["ar", "web"], "hosts": ["models.example.com"]`.

A note and a model on a picture:

```jsonc
{ "id": "ar", "component": "ARScene", "height": 420,
  "images": [{ "id": "poster", "src": "https://example.com/poster.png", "width": 0.3 }],
  "nodes": [
    { "id": "note", "kind": "text", "text": "Opening night", "size": [0.3, 0.08], "position": [0, 0.05, 0], "anchor": "image:poster" },
    { "id": "mascot", "kind": "model", "src": "https://models.example.com/fox.glb", "size": 0.15, "position": [0.1, 0.08, 0], "animation": "Walk", "anchor": "image:poster" }
  ] }
```
with `"permissions": ["ar", "web"], "hosts": ["example.com", "models.example.com"]`.

`utopia-check` says what to fix: a missing `"ar"` permission, a `src` host missing from `hosts`, a model that isn't `.glb` or `.gltf`, an `anchor` of `image:x` with no image `x` in `images`, an image with no `width`, an unknown node `kind`.
