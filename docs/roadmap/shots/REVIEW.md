# SHOTS review (2.8 apps), master a41fe146
Method: expo web export of the lane (build via `expo export`; the brief's `vite build` has no index.html), scripts/serve.mjs on 127.0.0.1:8194 (8094 was held by another process), playwright 390x844 and 1440x900, shot 1 = after "Allow & open", shot 2 = after first add/new button. PNGs in ~/.cache/utopia-shots (not committed). Judged 390 pair for all, 1440 for tip-and-split, care-circle, shop-orders only (inference: same layout elsewhere).
Fresh profile = empty state everywhere: no sample data, so lists were never judged populated.

## Cross-cutting (hit most apps)
- C1 Empty first screen: "Nothing here yet." + "Show me a demo / Try with sample data" above KPI tiles reading 0 / 0/0 / $0.00. Tiles of zeros look broken.
- C2 Add form is a long generic sheet (Dictate notes, Photo, Read words in photo, Use my location, Sketch, Pick from contacts) on apps where these mean nothing (world-haptics, world-toys, multitrack-mixer, spatial-mix).
- C3 Dates show raw `mm/dd/yyyy` native input plus Today/Tomorrow/Next week chips (shop-service-desk, huddle-rooms, watch-rooms): double control.
- C4 Tab bars clip at 390 (shop-orders "Ta|", field-survey "Cl|", field-inspection "C|", world-placements "M|"): no scroll hint.
- C5 Header action pill collides with title (world-placements "+ Placement" overlaps "World Placements").
- C6 1440: content is a left-aligned 750px column in a 1100px area; fine but sparse; apps do not use width (no 2-pane list+detail).

## Apps
| app | score | file |
|---|---|---|
| K19 workspace | 5 | apps/workspace.utopia.json |
| K20 home-finder | 4 | apps/home-finder.utopia.json |
| K21 tip-and-split | 8 | apps/tip-and-split.utopia.json |
| K22 automations | 6 | apps/automations.utopia.json |
| K23 live-hub | 4 | apps/live-hub.utopia.json |
| care-circle | 6 | apps/care-circle.utopia.json |
| shop-orders | 6 | apps/shop-orders.utopia.json |
| shop-service-desk | 6 | apps/shop-service-desk.utopia.json |
| field-survey | 6 | apps/field-survey.utopia.json |
| field-inspection | 6 | apps/field-inspection.utopia.json |
| world-placements | 4 | apps/world-placements.utopia.json |
| world-toys | 4 | apps/world-toys.utopia.json |
| world-haptics | 4 | apps/world-haptics.utopia.json |
| agents-studio | 6 | apps/agents-studio.utopia.json |
| clip-trimmer | 4 | apps/clip-trimmer.utopia.json |
| multitrack-mixer | 4 | apps/multitrack-mixer.utopia.json |
| spatial-mix | 4 | apps/spatial-mix.utopia.json |
| huddle-rooms | 5 | apps/huddle-rooms.utopia.json |
| watch-rooms | 5 | apps/watch-rooms.utopia.json |
| privacy | 5 | settings route /settings/privacy |
| accessibility | 8 | settings route /settings/accessibility |
| Create | 7 | src/shell/sys (create) |
| requests | n/a | not shot |

### workspace 5
1. Home is a plain list of 5 link cards under 0/$0.00/0 tiles; no primary action. Fix: add a "+ Task" header action in apps/workspace.utopia.json.
2. Shot 2 identical to shot 1: first matching button did nothing visible (dead or off-screen). Wire the primary button to the task form.
3. Cards are text-heavy (subtitle lists); shorten to one noun each.
### home-finder 4
1. Title "Find my things" is huge and collides with the "Say it" pill; shrink heading to the app-bar size.
2. Empty Find tab: search box + two buttons, nothing explains what to do; add a first-run hint row ("Pin the first item") and hide Map/Tags/Home tabs until items exist.
3. Shot 2 unchanged: Pin an item / AR view buttons did not open anything on web (AR expected, but Pin should open a form).
### tip-and-split 8
1. Best screen: one-screen calculator, clear primary. 2. Slider thumbs are tiny vs rivals (Tab/Splitwise); enlarge hit target. 3. "Share with the table" and "Split by item" equal weight; make second secondary outline. Shows "Nothing here yet. Show me a demo" above a working calculator: hide that banner for stateless apps.
### automations 6
1. New-rule form is a tall pill wall (10 triggers) then four free-text fields; group triggers in a picker, default to "At a time". 2. Tile "Last run" blank with no label value; show "never". 3. Five buttons in a wrapped row (New rule, History, Undo last run, Pause all, Details): keep New rule + History, move rest under a "more" menu.
### live-hub 4
1. Only one button "Open the family chat"; tabs Calls/Party/Car/People show same screen (shot 2 = shot 1). Each tab needs its own primary action. 2. Huge empty area; no content or status. 3. Demo banner again above nothing.
### care-circle 6
1. "+ Care Item" red pill is correct primary, good. Zero tiles + "By Type No data yet" chart section on empty: hide chart until data. 2. Form has Photo button as first element above fields; move to bottom. 3. Placeholder "e.g. Grandma" fine; Due date double control (C3).
### shop-orders 6
1. Tabs clipped (C4). 2. Sort by chips (5) before empty list; collapse sort into one menu. 3. Form: status chips wrap to 2 rows and Total shows "0" spinner; fine but long.
### shop-service-desk 6
1. Same as shop-orders; 4 filter chips + 5 sort chips above empty list. 2. Due date mm/dd/yyyy blank (C3). 3. "Dictate details" button above checkbox: reorder.
### field-survey 6
1. Quick-add + tab bar clipped ("Cl"). 2. Sort chips and 4 filter chips on empty list. 3. Form has "Dictate notes" and more below the fold; primary Save not visible at 390 without scroll: pin Save.
### field-inspection 6
1. Tile label wraps "Inspection / s" (broken word); shorten to "Done". 2. Tabs clipped. 3. Pick from contacts button in an inspection form is irrelevant.
### world-placements 4
1. Header pill overlaps title (C5). 2. Tile "Placement / s" and "Snapped to surface" wrap badly. 3. Form: second field has no label (blank label above "e.g. Living room"); add "ROOM" label.
### world-toys 4
1. "Avg Best stack" tile wraps three lines. 2. No 3D/AR preview anywhere: a "toys" app with only a form is below the bar. 3. Photo / Read words / Use my location irrelevant (C2).
### world-haptics 4
1. No way to feel a pattern: needs a "Play" button per kind (tick/thud/rumble). 2. C2 irrelevant buttons (Photo, Read words, Use my location, Sketch). 3. Tile "Total Strength" meaningless to user.
### agents-studio 6
1. Form has Save/Cancel, good; goal needs Dictate button above field. 2. "Calls a day by Runs" chart + "Run history" empty headings on empty state: hide. 3. "May do" field with `notes.*` example is jargon.
### clip-trimmer 4
1. No waveform or player: the trimmer has two number fields (start/end seconds). Needs a timeline control. 2. Date + Notes irrelevant in a trim form. 3. "Fade" tile 0/0 unexplained.
### multitrack-mixer 4
1. Gain slider only; no meters, no per-track fader column, no play button. 2. Mute/Solo checkboxes instead of toggles. 3. Dictate/Record/Loop buttons stacked in sheet (C2).
### spatial-mix 4
1. Azimuth/elevation as number inputs: needs a 2D pad or dial. 2. Tiles in "deg" wrap awkwardly. 3. C2 buttons.
### huddle-rooms 5
1. Rooms with Day/Until date inputs and Who, but no join / invite / "Start huddle" action. 2. Date double control (C3). 3. Tabs Timeline/Calendar/Table useless when empty.
### watch-rooms 5
1. Same as huddle-rooms; no "Start watching" or invite link. 2. Hot-pink +Room pill vs blue Huddle: inconsistent accent for sibling apps. 3. C3.
### privacy 5
1. List shows apps with permission chips and "Waiting for your OK"; the usage counts row asked for was not visible in the first screen (scroll not tested): unverified. 2. Each row is dense text (permissions joined by dots); use icons. 3. "5 min" lock pill has no label of what it is besides left text.
### accessibility 8
1. "Large text and big buttons (one tap)" button present and prominent: good. 2. Radios use same pill style for select vs action, ok. 3. "Changing this reloads Utopia." small and low contrast.
### Create 7
1. Template families list is clear; second shot (All families -> Play) shows cards with Get / Change it with AI. 2. No "no-setup path" entry (text box to describe an app) visible above the fold: not found in 390 first screen. 3. Card descriptions 4 lines long; trim to one.
### requests
- /requests and /settings/requests do not resolve ("That page doesn't exist" / "No settings match"). Route not discovered; not verified. It is likely reached through an in-app link (inbox/sharing).

## Fix lanes
- FX1 empty-state + home: apps/workspace, home-finder, live-hub, tip-and-split (.utopia.json): C1 banner hide, primary actions, live-hub tabs.
- FX2 family forms (shop-*, field-*, care-circle, huddle-rooms, watch-rooms, agents-studio JSON): C3 date, C4 tab clip, tile labels, chart hide, sort collapse.
- FX3 world/media (world-*, clip-trimmer, multitrack-mixer, spatial-mix JSON): drop irrelevant buttons (C2), C5 title overlap, add play/preview, pad controls. Possible core need for pad/waveform controls: needs spec check.
- FX4 system: privacy usage row/icons, Create no-setup entry, requests route reachability (src/shell/sys/*.ts, sys JSON).
