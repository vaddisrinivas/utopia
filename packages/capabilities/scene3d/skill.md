## 3D (Scene3D)

`Scene3D` draws 3D as data. Props (all optional, any may be a `{"@path"}` binding): `width`, `height`, `background` (hex or theme name), `camera` `{kind: orbit|fixed|first, position, target, fov}`, `environment` (studio, day, sunset, night, none), `lights` `[{kind: ambient|directional|point|spot|hemisphere, color, intensity, position}]`, `autoRotate` (true or degrees a second), `nodes`.
Each node: `id`, `kind`, `position` `[x,y,z]`, `rotation` degrees, `scale` (number or `[x,y,z]`), `material` `{preset: matte|plastic|metal|wood|rubber|gold|glass|emissive|wire, color, metal, rough, opacity}`, `onTap` (an action; `/$event/id` is the node's id).
Metres for position and size, degrees for rotation; a `size` or `scale` of one number is a cube. Kinds and what each needs: `box` size `[w,h,d]`; `sphere` size the diameter; `plane` size `[w,h]`; `cylinder` size `[diameter,h]`; `text` `text` (size `[_,height,depth]`); `extrude` `path` (SVG d with M L H V C Q Z; size `[width of 100 path units,_,depth]`); `model` `src` (size the largest side, `animation` a clip name; no size: as the file is); `group` `children` (nodes in the group's space, up to 6 deep). Light `intensity`: 1000 is an ordinary light, ambient 400; a `directional` light takes `direction`.
Colours are `#rrggbb` or theme names (accent, danger, good, warn, text, muted, bg, surface, raised, border, series0..7), so scenes follow the theme.
- To make an object with no model file, build it from primitives in a `group` (a chair: a box seat, a box back, four cylinder legs). Reuse `group` for parts that move together.
- A model's `src` is a file the app holds or an https URL on a declared host: put the host in `utopia.hosts` and `"web"` in `permissions`. Never invent a URL; if you have no real model, use primitives. glb only, 25 MB at most.
- No shaders, no scripts: change a look with `material.preset`, not code. `size` is required for box, sphere, plane and cylinder; `text` for text; `path` for extrude; `src` for model; `children` for group. The check says which node is wrong and how to fix it.
- Tappable page: a few `text` or `box` nodes, each with `onTap: {"event": {"name": "<action>"}}`, and a `fixed` camera.
- View in your room: `viewInRoom: true` adds a button that opens the scene's first `model` in the phone's own AR viewer (iPhone: AR Quick Look, Android: Scene Viewer). Both fetch the file from the web, so the model's `src` (glb, for Android) and its `usdz` (iPhone, a `.usdz` file you supply; Utopia never converts a glb) must be https links on hosts in `utopia.hosts`, 25 MB at most. A file inside the app can't be handed to them. No usdz means iPhone says so plainly. On the web it works too: iPhone Safari opens the usdz in AR Quick Look, and Android Chrome starts a WebXR AR session (point at a table or the floor, tap to place; pinch, twist, drag, Tilt and Level adjust it; Chrome without Google Play Services for AR says to install it). Mac and Windows show a note that it needs a phone. No permission needed.
- VR: `vr: true` adds "Enter VR" (a WebXR session; only shown where the browser has it, like Quest or Vision Pro) and "Cardboard" (a full-screen split view for a phone in a headset, looking around with the phone's motion). Auto-rotate is off in VR and a comfort note is shown; reduced motion pauses animations. An app that sets `vr: true` also lists `headset` among its devices.
```json
{"id": "view", "component": "Scene3D", "width": 320, "height": 240, "autoRotate": true,
 "camera": {"kind": "orbit", "position": [2.4, 1.8, 2.6], "target": [0, 0.5, 0]},
 "nodes": [{"id": "table", "kind": "group", "children": [
   {"id": "top", "kind": "cylinder", "size": [1.8, 0.08], "position": [0, 0.7, 0], "material": {"preset": "matte", "color": "warn"}},
   {"id": "leg", "kind": "cylinder", "size": [0.16, 0.7], "position": [0, 0.35, 0], "material": {"preset": "metal", "color": "muted"}},
   {"id": "vase", "kind": "sphere", "size": 0.4, "position": [0, 0.95, 0], "material": {"preset": "glass", "color": "accent"}}]}]}
```

Model viewer (host declared in `utopia.hosts`):

```json
{"id": "robot", "component": "Scene3D", "height": 300, "environment": "day", "camera": {"kind": "orbit", "position": [0, 1, 3]},
 "nodes": [{"id": "r", "kind": "model", "src": "https://models.example.com/robot.glb", "size": 2, "animation": "Walk"}]}
```

Tappable 3D menu (actions `play` and `quit` exist in `utopia.actions`):

```json
{"id": "menu", "component": "Scene3D", "height": 220, "camera": {"kind": "fixed", "position": [0, 0, 4]},
 "nodes": [
  {"id": "play", "kind": "text", "text": "Play", "size": [1, 0.6, 0.1], "position": [0, 0.5, 0], "material": {"color": "good"}, "onTap": {"event": {"name": "play"}}},
  {"id": "quit", "kind": "text", "text": "Quit", "size": [1, 0.6, 0.1], "position": [0, -0.5, 0], "material": {"color": "danger"}, "onTap": {"event": {"name": "quit"}}}]}
```

Model with the system AR viewer and VR (host declared in `utopia.hosts`):

```json
{"id": "shoe", "component": "Scene3D", "height": 300, "environment": "studio", "vr": true, "viewInRoom": true, "camera": {"kind": "orbit", "position": [0, 1, 3]},
 "nodes": [{"id": "s", "kind": "model", "src": "https://models.example.com/shoe.glb", "usdz": "https://models.example.com/shoe.usdz", "size": 1}]}
```
