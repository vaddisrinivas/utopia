---
title: Drawing, charts and animation
summary: Show SVG, Vega-Lite charts, Skia drawings and Rive animations in an app, move anything with animation props, and turn a drawing into a picture.
---

# Drawing, charts and animation

An app draws with data, not code. Each block takes plain JSON, and any value can come from the app's data (`{"@path": "/n"}`). The Draw Gallery app (`apps/draw-gallery.utopia.json`) shows one of each.

| Block | You give it | Good for |
| --- | --- | --- |
| `Svg` | `svg` markup with `{{name}}` holes, `values` to fill them | Badges, gauges, diagrams |
| `VegaChart` | `spec` (Vega-Lite JSON), `data` (the app's rows) | Any chart: lines, bars, scatter, layers |
| `Skia` | `draw`: a list of commands, `onTap` and `onDrag` actions | Games, boards, effects, shaders |
| `Rive` | `url` of a .riv file, `machine`, `inputs`, `events` | Designer-made animation that reacts to the app |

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

## Animation on any block

Any block may carry `from`, `animate`, `exit` and `transition`, the way Moti takes them: `"from": {"opacity": 0}, "animate": {"opacity": 1}, "transition": {"type": "timing", "duration": 300}`. Values can be bound. `visible` (bound) set to false plays `exit`, then removes the block. With Reduce Motion on (Settings → Accessibility, or the system), everything lands at once.

## Pictures for widgets, the lock screen, a watch or a notification

Those places show pictures, not live blocks. `{"native": "picture", "args": {...}, "into": "/pic"}` renders an `svg` (with `values`), a Vega-Lite `chart` (with `data`) or `skia` commands as a PNG kept in the app's files, and puts its address in `/pic`. Give `width` and `height` (up to 4096) and optionally `background`. Pass that address as `image` to a `notify` and iPhone shows it with the reminder; other places show the text alone. Skia pictures leave out `image` commands.

For code, `makePicture(args, hosts)` in `packages/native/picture.tsx` is the same function: it returns a data address on the web and a cache file on phones.

## Where it won't work

- Skia and Rive need WebAssembly on the web (every current browser has it), or the phone app on a phone. Without them the block shows a short note and the rest of the app works.
- Rive files from a host the app didn't list are refused.
- The Mac app runs the web build, so it works there too.
