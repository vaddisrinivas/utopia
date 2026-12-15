---
title: Drawing, charts and animation
summary: Show SVG, Vega-Lite charts, Skia drawings, Rive animations and 3D scenes in an app, move anything with animation props, and turn a drawing into a picture.
---

# Drawing, charts and animation

An app draws with data, not code. Each block takes plain JSON, and any value can come from the app's data (`{"@path": "/n"}`). The Draw Gallery app (`apps/draw-gallery.utopia.json`) shows one of each.

| Block | You give it | Good for |
| --- | --- | --- |
| `Svg` | `svg` markup with `{{name}}` holes, `values` to fill them | Badges, gauges, diagrams |
| `VegaChart` | `spec` (Vega-Lite JSON), `data` (the app's rows) | Any chart: lines, bars, scatter, layers |
| `Skia` | `draw`: a list of commands, `onTap` and `onDrag` actions | Games, boards, effects, shaders |
| `Rive` | `url` of a .riv file, `machine`, `inputs`, `events` | Designer-made animation that reacts to the app |
| `Scene3D` | `nodes` (shapes, text, models, groups), `camera`, `lights`, `environment` | 3D objects, product viewers, tappable 3D pages |
| `Plot3D` | `data` (the app's rows), `kind` (scatter, bars, surface), `xKey`, `yKey`, `zKey` | A 3D chart of a list; tap a point for its row |
| `Thumb3D` | `src` (a glb) or `nodes`, `width`, `height` | A 3D item as a picture in a list row |

## Svg

Scripts, event handlers, foreign content and links to hosts the app didn't list in `hosts` are removed before it shows. A value that goes into the markup is escaped.

## VegaChart

`data` replaces the data in the spec, so a spec with no data of its own plus `"data": {"@path": "/rows"}` charts the app's list. The chart is drawn on the device with no network. A spec that loads its own `url` data needs that host in `hosts`. The chart library loads the first time a screen uses it (about 290 KB, compressed).

## Skia

`draw` is a list of commands, each with a `t`:

- `rect` (`x y w h r`), `circle` (`x y r`), `oval`, `line` (`x1 y1 x2 y2`), `path` (`d` as SVG path text), `text` (`x y size text`), `image` (`url x y w h`)
- `group` with `draw` (more commands) and `transform`, like `[{"translateX": 10}, {"rotate": 0.5}]` (radians)
- `shader` with `src` (SkSL text), `uniforms`, and `animate: true` to get `iTime` in seconds. `iResolution` is always set.

Shapes take `fill`, `stroke` and `width`, `opacity`. A fill can be a gradient: `{"linear": {"from": [0, 0], "to": [300, 0], "colors": ["#6366f1", "#ec4899"]}}` or `{"radial": {"c": [0, 0], "r": 30, "colors": [...]}}`.

`onTap` and `onDrag` are actions. Their `$event` carries `x` and `y` in the drawing's own points, so an op can read `/$event/x`. On Android TV the canvas takes focus with the arrow keys and Select taps its middle.

On the web, Skia's wasm loads from the app's own files the first time an app draws with it. Where it can't load, the block says "Skia drawing isn't available here".

## Rive

`url` must be on the app's `hosts` (or a file the app already holds). `machine` names the state machine; each key of `inputs` is one of its inputs (a number or a true/false). `events` maps a Rive event's name to an action, which gets `name` and the event's properties in its context.

## Scene3D

One 3D engine for every device: three.js on WebGPU (Metal on iOS, Vulkan on Android), and WebGL2 on the web where WebGPU is missing. It loads the first time an app shows a scene. Every prop is plain JSON and can be bound to the app's data.

```json
{
  "spec": "2",
  "name": "Chair",
  "description": "A chair made of boxes, with a tappable seat.",
  "utopia": {"id": "chair", "actions": {"sit": [{"op": "increment", "path": "/sits", "by": 1}]}},
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "home",
        "catalogId": "https://utopia.dev/catalog/v1",
        "dataModel": {"sits": 0},
        "components": [
          {"id": "root", "component": "Column", "children": ["view", "count"]},
          {
            "id": "view",
            "component": "Scene3D",
            "width": 320,
            "height": 240,
            "autoRotate": true,
            "environment": "studio",
            "camera": {
              "kind": "orbit",
              "position": [2.4, 1.8, 2.6],
              "target": [0, 0.5, 0],
              "fov": 50
            },
            "lights": [{"kind": "point", "position": [0, 3, 0], "intensity": 1000}],
            "nodes": [
              {
                "id": "chair",
                "kind": "group",
                "position": [0, 0, 0],
                "children": [
                  {
                    "id": "seat",
                    "kind": "box",
                    "size": [1, 0.1, 1],
                    "position": [0, 0.5, 0],
                    "material": {"preset": "plastic", "color": "accent"},
                    "onTap": {"event": {"name": "sit"}}
                  },
                  {
                    "id": "back",
                    "kind": "box",
                    "size": [1, 1, 0.1],
                    "position": [0, 1, -0.45],
                    "material": {"preset": "plastic", "color": "accent"}
                  },
                  {
                    "id": "leg",
                    "kind": "cylinder",
                    "size": [0.1, 0.5],
                    "position": [0.4, 0.25, 0.4],
                    "material": {"preset": "metal", "color": "muted"}
                  }
                ]
              }
            ]
          },
          {
            "id": "count",
            "component": "Text",
            "text": {"@call": "formatString", "args": {"value": "Sat ${/sits} times"}}
          }
        ]
      }
    }
  ]
}
```

**Scene props** (all optional):

| Prop | Meaning |
| --- | --- |
| `width`, `height` | Size in points (default 300, 16 to 4096). |
| `background` | A hex or a theme colour name; `"transparent"` shows what is behind. Default: the theme's background. |
| `camera` | `{kind, position, target, fov}`. `kind` is `orbit` (drag turns around `target`), `fixed` (no drag) or `first` (drag looks around from `position`). `fov` is degrees, 10 to 120. |
| `environment` | `studio` (default), `day`, `sunset`, `night` or `none`: a sky tint and a key light. |
| `lights` | Up to 8 of `{kind, color, intensity, position, direction}`; `kind` is `ambient`, `directional`, `point`, `spot` or `hemisphere` (`ground` is its second colour). `intensity` 1000 is an ordinary light (ambient 400), the same scale as `ARScene`; a directional light shines along `direction`. |
| `autoRotate` | `true` (20 degrees a second) or a number of degrees a second. Off under reduced motion, and for a `first` camera. |
| `nodes` | Up to 100 things to show (a group's parts count), below. |

**Nodes** are shared with `ARScene`: metres for position and size, degrees for rotation. Each has an `id` (unique) and a `kind`, plus `position` `[x, y, z]`, `rotation` `[x, y, z]`, `scale` (a number or `[x, y, z]`), a `material` and an `onTap` action. The tapped node's `id` is in `$event`, so an op reads `/$event/id`.

| `kind` | Needs | `size` (metres; one number is a cube, `[width, height]` gets a depth of 2 cm) |
| --- | --- | --- |
| `box` | `size` | `[width, height, depth]` |
| `sphere` | `size` | the diameter |
| `plane` | `size` | `[width, height]` (faces up before `rotation`) |
| `cylinder` | `size` | `[diameter, height]` |
| `text` | `text` | `[_, height, depth]`; Latin letters, in the bundled typeface |
| `extrude` | `path` | `[width, _, depth]`; `path` is SVG path text with `M L H V C Q Z` (y down), and 100 path units come out `width` metres wide |
| `model` | `src` | the largest side (centred and scaled to fit); no `size` leaves it as the file is |
| `group` | `children` | none; its `children` are nodes placed in its own space, up to 6 levels deep, so an object made only of primitives needs no model file |

`material` is `{preset, color, metal, rough, opacity}`. `preset` is `matte`, `plastic` (default), `metal`, `wood`, `rubber`, `gold`, `glass`, `emissive` or `wire` (a preset has its own colour unless `color` is given); `metal`, `rough` and `opacity` (0 to 1) override it. `color` is `#rgb`, `#rrggbb` or a theme colour name (`accent`, `accentText`, `danger`, `good`, `warn`, `text`, `muted`, `bg`, `surface`, `raised`, `border`, `white`, `black`, `series0` to `series7`), so scenes follow the theme.

A `model` node plays one glTF animation clip: `"animation": "Walk"`.

**What a model may be.** A glb or glTF file from the app itself (a relative or `data:` address) or an `https` address on one of the app's `hosts` (with permission `web`; the consent screen lists the hosts). Anything else is refused when the app is checked, and again when it runs if the address came from data. The file may be 25 MB at most, is read as glTF only (no scripts) and must hold its buffers and images inside itself: use a glb. Apps have no shaders; `material.preset` is the way to change a look.

**When something is wrong**, the check names it: `Scene3D view: nodes[1] "seat" is a box and needs size: [width, height, depth]`. A scene that can't start says so in one line.

### View in your room, and VR

Two switches on any `Scene3D` add buttons under it; neither needs a permission.

- **`viewInRoom: true`** opens the scene's first `model` in the phone's own AR viewer: AR Quick Look on iPhone, Scene Viewer on Android. Both load the file from the web, so the model's `src` (a glb, for Android) and its `usdz` (a USDZ file for iPhone, which you supply: Utopia never converts a glb) must be `https` addresses on the app's `hosts`, 25 MB at most. The host is checked again each time the button is pressed. A file held inside the app can't be handed to the viewer, and a model with no `usdz` says so on iPhone. On the web, iPhone Safari opens the usdz in AR Quick Look and Android Chrome starts an AR session on the floor or a table (tap to place; pinch to resize, twist to turn, drag to raise, Tilt and Level; if Chrome has no Google Play Services for AR it says to install them). Mac and Windows show a note that it needs a phone.
- **`vr: true`** adds **Enter VR** where the browser has WebXR and a headset can be used (Quest, Vision Pro, a computer; the button is not shown on ordinary phones and tablets, which have Cardboard instead). The scene stands on a table in front of you, and a controller ray or the gaze dot selects a node and **Cardboard**, a full-screen split view for a phone in a headset that follows the phone's motion (drag to look where there is no motion sensor). Auto-rotate is off in VR, a comfort note is shown, and reduced motion pauses animations. WebXR runs the scene on WebGL2. In a Quest, Pico or Wolvic browser the button is on by default (hands and controllers select a node like a tap), and the scene lists `headset` among the devices it works on; `vr: false` turns both off.

```json
{"id": "shoe", "component": "Scene3D", "height": 300, "vr": true, "viewInRoom": true,
 "nodes": [{"id": "s", "kind": "model", "src": "https://models.example.com/shoe.glb", "usdz": "https://models.example.com/shoe.usdz", "size": 1}]}
```


## Plot3D

A list as a 3D chart on the same engine as Scene3D. `data` is bound like a `Plot`'s; each row has an x, a y and a value z that sets the height (`xKey`, `yKey`, `zKey`, default `x`, `y`, `z`).

- `kind: "scatter"` puts a point per row; `"bars"` draws an x by y grid of bars (`zKey` summed in a cell); `"surface"` draws a sheet over the same grid (a missing cell is 0). `seriesKey` colours by a field from the theme's series colours. `xLabel`, `yLabel` and `zLabel` name the axes, which come with tick labels. Drag to orbit.
- `onTap` runs when a point, bar or surface cell is tapped, with `/$event/row` (that row, so `/$event/row/name` reads a field) and `/$event/index` (its place in `data`).
- At most 5000 points (70 by 70 for bars and a surface). Past that the chart shows the first ones and says how many.
- Without WebGPU and WebGL2 the same data shows as a flat 2D `Plot` (bars for `bars`, a line otherwise, `xKey` as the label and `zKey` as the value).

```json
{ "id": "sales", "component": "Plot3D", "kind": "bars", "data": { "@path": "/sales" }, "xKey": "region", "yKey": "quarter", "zKey": "amount",
  "xLabel": "Region", "yLabel": "Quarter", "zLabel": "Sales", "height": 280, "onTap": { "event": { "name": "pick" } } }
```

## Thumb3D

A 3D item as a picture, so a list row can show one without a live canvas. The model's first frame is drawn once, off screen, one at a time, and kept in memory while the app runs; the row then shows it like an `Image`. Give `src` (a glb or glTF the app holds, or on a declared host) or `nodes` as Scene3D takes them, `width` and `height` (default 96), and optionally `environment`, `camera` (`position`, `target`) and `label`. Bind `src` to a field in a List template: `"src": {"@path": "model"}`. On the web it draws the real frame; on a phone it shows a cube placeholder, because the phone's 3D canvas can't be read back off screen yet.

## Cards that tilt

`depth: true` on a `Card` makes it tip a few degrees toward the pointer on the web and desktop, and with the phone's tilt on a phone. On a `List` it does the same for each row. A theme pack with `"depth": true` turns it on for every Card; `depth: false` on one Card turns that one off. It is always off with Reduce Motion or e-ink, and off unless asked for.

## Animation on any block

Any block may carry `from`, `animate`, `exit` and `transition`, the way Moti takes them: `"from": {"opacity": 0}, "animate": {"opacity": 1}, "transition": {"type": "timing", "duration": 300}`. Values can be bound. `visible` (bound) set to false plays `exit`, then removes the block. With Reduce Motion on (Settings → Accessibility, or the system), everything lands at once.

## Pictures for widgets, the lock screen, a watch or a notification

Those places show pictures, not live blocks. `{"native": "picture", "args": {...}, "into": "/pic"}` renders an `svg` (with `values`), a Vega-Lite `chart` (with `data`) or `skia` commands as a PNG kept in the app's files, and puts its address in `/pic`. Give `width` and `height` (up to 4096) and optionally `background`. Pass that address as `image` to a `notify` and iPhone shows it with the reminder; other places show the text alone. Skia pictures leave out `image` commands.

For code, `makePicture(args, hosts)` in `packages/native/picture.tsx` is the same function: it returns a data address on the web and a cache file on phones.

## Where it won't work

- Skia and Rive need WebAssembly on the web (every current browser has it), or the phone app on a phone. Without them the block shows a short note and the rest of the app works.
- Rive files from a host the app didn't list are refused.
- Scene3D needs WebGPU or WebGL2: every current browser has one, and the phone app uses WebGPU. A device with neither shows "3D isn't available here" (a `Plot3D` shows its flat 2D chart instead), and the rest of the app works. On a phone, model textures are not drawn yet: a model keeps its colours.
- View in your room needs the iPhone or Android app. Enter VR needs a browser with WebXR; Cardboard needs a phone (without a motion sensor it falls back to dragging).
- The Mac app runs the web build, so it works there too.
