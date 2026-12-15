## Model thumbnails (Thumb3D)

`Thumb3D` shows a 3D item as a picture, so a list row can have one without a live canvas. Give `src` (a `.glb` or `.gltf` from the app, or an https URL on a host in `utopia.hosts`, with permission `web`) or `nodes` (as Scene3D takes them); `width` and `height` default to 96. Optional `environment`, `background`, `camera` (`{position, target}`) and `label` (for screen readers). Bind `src` to the row's field in a List template. Phones show a placeholder cube for now; the web draws the real first frame once and keeps it.

```json
{"id": "thumb", "component": "Thumb3D", "width": 96, "label": "Chair", "nodes": [{"id": "seat", "kind": "box", "size": [1, 0.1, 1], "material": {"preset": "plastic", "color": "accent"}}, {"id": "back", "kind": "box", "size": [1, 1, 0.1], "position": [0, 0.5, -0.45], "material": {"preset": "plastic", "color": "accent"}}]}
```
