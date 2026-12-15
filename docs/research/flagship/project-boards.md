# Flagship research: project boards

Apps: `apps/kanban-sprint-board.utopia.json` (ksb, Sprint Cards), `apps/project-task-board.utopia.json` (ptb, Project Tasks).

What they do now (A7c): a board in three columns (Todo, Doing, Done) with a Move button on every card, priority and type/project chips, owner, story points (ksb) or hour estimates (ptb), due date with a morning reminder, a checklist per card, a photo attachment, a work-in-progress limit with a warning, sprints/cycles with a backlog and "start the next one" that carries unfinished work over, charts by stage and owner, a due-date Calendar, search, share, add to calendar. ptb also flags blocked tasks. Both share their lists (`shares`); they don't read each other, because one board per team is enough.

Before (A11): items with a status picker, filters, search, owner, due Calendar, donut chart, share, calendar, notify; no columns, no checklists, no sprints.

Sources: A7c checked every rival's own site or help pages (one per rival). Counts only where that page shows the feature.

## Rivals

| # | Name | Platforms (as shown) | Source |
|---|---|---|---|
| 1 | Trello | web, iOS, Android | https://support.atlassian.com/trello/docs/add-and-customize-cards-and-lists/ |
| 2 | Jira | web | https://www.atlassian.com/agile/tutorials/how-to-do-kanban-with-jira |
| 3 | Linear | web | https://linear.app/docs/parent-and-sub-issues |
| 4 | Asana | web | https://help.asana.com/s/article/subtasks |
| 5 | ClickUp | web | https://clickup.com/features/views |
| 6 | monday.com | web | https://support.monday.com/hc/en-us/articles/115005333969-The-Timeline-Column |
| 7 | Zoho Sprints | web | https://www.zoho.com/sprints/what-is-zoho-sprints.html |
| 8 | Businessmap | web | https://knowledgebase.businessmap.io/hc/en-us/articles/360019128471-What-Is-a-WIP-Limit-and-How-to-Set-It-Up |
| 9 | Wrike | web | https://www.wrike.com/features/kanban-boards/ |
| 10 | Breeze | web | https://www.breeze.pm/tour |

## Common features (3+ rivals)

| Feature | # | Rivals | ksb | ptb | Block if Needs |
|---|---|---|---|---|---|
| Status columns | 10 | 1-10 | Has (three columns, Move button) | Has | |
| Drag cards between columns | 5 | 1-5 | Has (S1 Board block: hold and drag; arrows too) | Has | |
| Assignee | 4 | 1,3,4,5 | Has | Has | |
| Due dates | 3 | 1,4,5 | Has | Has | |
| Labels / priority | 5 | 1,3,5,7,8 | Has (priority, type pills) | Has (priority, project pills) | |
| Checklists / subtasks | 3 | 1,3,4 | Has | Has | |
| Attachments | 3 | 1,3,4 | Has (photo) | Has (photo) | |
| Due-date reminders | 4 | 1,3,6,9 | Has | Has | |
| Work-in-progress limits | 3 | 2,8,9 | Has (limit + warning) | Has | |
| Swimlanes (rows by person or class) | 3 | 2,7,8 | Needs | Needs | Grouped lists |
| Automation rules on change | 7 | 1,3,4,5,6,9,10 | Has (Board `rules`, workflow-shaped: moved to Done sets its done date, moved out clears it; Workflows' `changed` for more) | Has | |
| Reports / charts | 5 | 1,2,3,5,7 | Has | Has | |
| Sprints / cycles and backlog | 4 | 2,3,5,7 | Has | Has | |
| Calendar / list views | 7 | 1,3,4,5,6,9,10 | Has | Has | |
| Filter / search | 4 | 1,3,4,5 | Has | Has | |
| Shared multi-user boards | 10 | 1-10 | Has (S1: live share with roles, who's in, Invite) | Has | |

Sync across devices is Has for both (shell feature), not counted. Estimates show on Zoho Sprints (story points) and Breeze (time tracking) only, so they are not counted; both apps have them.

## Scores

- Before (A11 table): ksb Has 6/11 = 55%, reachable 73%; ptb the same.
- After A7c: ksb Has 12/16 = 75%. ptb the same.
- After S1 (Board block + sharing): ksb Has 15/16 = 94%; ptb the same. Needs: Grouped lists (swimlanes).

## Trello checklist (S1)

The Board block (`src/renderer/board.tsx`, data rules in `packages/blocks/board.ts`) against Trello's own guide (https://trello.com/guide/trello-101, https://support.atlassian.com/trello/docs/add-and-customize-cards-and-lists/).

| Trello feature | ksb / ptb | How |
|---|---|---|
| Several boards | Has | board chips over one card list; "+ Board"; cards from before boards sit on the first |
| Lists: add, rename, reorder | Has | the last tile adds; a list's header opens rename, ← →, remove when empty |
| List limit (WIP) | Has | per column, count turns red over it; the sprint banner stays |
| Cards in lists, open to edit | Has | tap opens the edit form |
| Drag cards between lists | Has | hold, drag, drop; ‹ › on each card; screen reader actions |
| Reorder cards in a list | Has | drop before a card; screen reader "Move up/down" |
| Invite members, roles | Has | Invite opens the live share (owner, editor, viewer) |
| Members on cards | Has | owner per card; the share lists people's names |
| Labels | Has | priority and type/project pills (a fixed set per app, not your own colours) |
| Due dates, overdue | Has | date on the card, red when late |
| Due reminders | Has | morning reminder |
| Checklists | Has | done/total on the card, edited in the card |
| Attachments | Has | photo |
| Automation (Butler) | Has | Board `rules` on a move; Workflows for rules across apps |
| Calendar view | Has | due-date calendar |
| Search and filter | Has | search, sprint/backlog and type filters |
| Real-time collaboration | Has | edits merge through your relay; open boards pull every 20 s |
| Works offline | Has | everything runs on the device |
| Comments and activity | Needs | no per-card thread |
| Archive cards | Needs | remove only (History can undo) |

18/20 = 90%. Not checked on a phone: dragging was tested in unit tests and the web pane, not with a finger on iOS or Android.
