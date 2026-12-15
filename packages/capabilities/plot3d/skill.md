## 3D charts (Plot3D)

`Plot3D` draws a list as a 3D chart on the Scene3D engine. `data` is bound like Plot's (`{"@path": "/rows"}`); each row has an x, a y and a value z (the height): `xKey`, `yKey`, `zKey` name the fields (defaults `x`, `y`, `z`).
- `kind: "scatter"`: one point per row; x and y may be numbers or words. `"bars"`: an x by y grid of bars, `zKey` summed per cell. `"surface"`: a sheet over the same grid (a missing cell is 0).
- `seriesKey` colours points and bars by that field, from the theme's series colours. `xLabel`, `yLabel`, `zLabel` name the axes; axes and tick labels are drawn for you. `width`, `height`, `autoRotate`. Drag to orbit.
- `onTap` runs when a point, bar or surface cell is tapped: `/$event/row` is the tapped row (`/$event/row/name`) and `/$event/index` its place in `data`.
- At most 5000 points (bars and surface: 70 x 70); the plot says how many it shows. Use a 2D `Plot` when the question is only a trend over time.
- Where WebGL2 and WebGPU are both missing the same data shows as a flat 2D `Plot`: you write nothing for that.

```json
{"id": "sales", "component": "Plot3D", "kind": "bars", "xLabel": "Region", "yLabel": "Quarter", "zLabel": "Sales", "height": 280, "autoRotate": true,
 "data": [{"region": "North", "quarter": "Q1", "sales": 12}, {"region": "North", "quarter": "Q2", "sales": 18}, {"region": "South", "quarter": "Q1", "sales": 9}, {"region": "South", "quarter": "Q2", "sales": 15}],
 "xKey": "region", "yKey": "quarter", "zKey": "sales"}
```
