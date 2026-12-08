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
| Drag cards between columns | 5 | 1-5 | Needs | Needs | Drag reorder |
| Assignee | 4 | 1,3,4,5 | Has | Has | |
| Due dates | 3 | 1,4,5 | Has | Has | |
| Labels / priority | 5 | 1,3,5,7,8 | Has (priority, type) | Has (priority, project) | |
| Checklists / subtasks | 3 | 1,3,4 | Has | Has | |
| Attachments | 3 | 1,3,4 | Has (photo) | Has (photo) | |
| Due-date reminders | 4 | 1,3,6,9 | Has | Has | |
| Work-in-progress limits | 3 | 2,8,9 | Has (limit + warning) | Has | |
| Swimlanes (rows by person or class) | 3 | 2,7,8 | Needs | Needs | Grouped lists |
| Automation rules on change | 7 | 1,3,4,5,6,9,10 | Needs | Needs | Change triggers (flows fire on item add only) |
| Reports / charts | 5 | 1,2,3,5,7 | Has | Has | |
| Sprints / cycles and backlog | 4 | 2,3,5,7 | Has | Has | |
| Calendar / list views | 7 | 1,3,4,5,6,9,10 | Has | Has | |
| Filter / search | 4 | 1,3,4,5 | Has | Has | |
| Shared multi-user boards | 10 | 1-10 | Needs | Needs | Shared spaces (Y13) |

Sync across devices is Has for both (shell feature), not counted. Estimates show on Zoho Sprints (story points) and Breeze (time tracking) only, so they are not counted; both apps have them.

## Scores

- Before (A11 table): ksb Has 6/11 = 55%, reachable 73%; ptb the same.
- After: ksb Has 12/16 = 75%; of the 12 features today's blocks can do, 12 (100%). ptb the same.
- Needs: Drag reorder, Grouped lists (swimlanes), Change triggers, Shared spaces.
