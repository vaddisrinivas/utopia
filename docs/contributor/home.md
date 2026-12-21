# Home

Back to the [contributor guide](index.md).

Home is the system app `apps/system/start.utopia.json`, drawn by `src/app/index.tsx` (the route, the wallpaper and the redraw triggers). Its data comes from the `apps`, `folders`, `pinnedGames`, `feed`, `workspaces` and `syncStatus` capabilities in `src/shell/sys/library.ts`. It is data: a layout change is an edit of the JSON file, not a new component.

## Layout

One body for every width. `homeBody` is a Row with `stackBelow: "medium"`: one column on a phone, two columns from the medium window class up (the renderer reads the content width, so the sidebar counts).

| Place | Left column | Right column |
| --- | --- | --- |
| Above both | workspace name (and the switcher when there are several), day and notes, search (phone only), Add, resume banners, the Edit Home page | |
| Body | Pinned, Recent, Coming up | Today (the apps' own `contributes.home` cards), Apps (folders and the grid, or the All apps list), Games |

Each installed app shows once: pinned, else under Recent (the six last used, not pinned, not in a folder), else in the grid, else inside its folder. The `apps` capability says which with `fav`, `recent`, `loose`, and `test/home-layout.test.tsx` checks it with 0, 5 and 60 apps at phone and desktop widths. Sections with nothing in them (Recent, Coming up, Today) are not drawn.

## What was on Home before (audit)

| Item | Where | Decision |
| --- | --- | --- |
| Search button | top, phone only (the sidebar has the search box from medium up) | keep |
| "Get more" tile | end of the grid (`tail`) | delete: the same route as Add and the Discover tab |
| "Get more apps" in Get started | wide only | merge into the one Add button, now on every width |
| "Ask Utopia anything" in Get started | wide only | delete: the search box asks |
| "Make an app" in Get started | wide only | delete: Search and Discover offer it |
| "Bring your data in" in Get started | wide only | delete: Settings has Import |
| Suggested apps list | wide only, each row opened Discover | delete: Add and Discover do the same |
| "New workspace" button | under the workspace name, always | delete: Settings > Workspaces makes one; the switcher stays |
| Coming up | phone (`soonSec`) and wide (`wSoonSec`), two copies | merge into one |
| Recent | `command` style (`recentSec`) and wide (`wRecentSec`), two copies; the same apps were also in the grid | merge into one, all styles, and the grid leaves them out |
| Pinned | `favsSec`, reused in the wide column | keep, one place |
| All apps (index style) | listed every app including the pinned ones | keep, without pinned and recent apps |
| "What do you want to do?" heading | `command` style only | delete |
| Widgets strip and "Today" glances (`spring`, `glanceSec`) | not reachable from the tree | delete |
| Three-column wide body (`wideCols`) | wide only | delete: replaced by the two-column Row |
| Games tile | end of the grid | keep |
| Settings, Inbox, Car buttons | TV only (`headBtns`) | keep: a TV has no tab bar |
| Sync warning | head, only when it needs you | keep |
| News, Since you were away, Parked, Back to the solo app | banners, only when due | keep |

## Compatibility

Kept: every stored key (`utopia:home`, pins, folders, archived, the Home page), every id and the three Settings > Home screen styles (`springboard`, `index`, `command`). `command` no longer has its own heading and Recent shows in all three. The `feed` capability lost `soonW`, `soonNone`, `recentNone`, `wideOn`, `narrow`, `fresh`, `suggestOn`, `suggest`, `glances` and `widgets` (nothing else read them). The `apps` rows gained `recent`. Add goes to `/discover` until the Settings lane's single Add entry lands; then change `addBtn`'s route in the JSON.
