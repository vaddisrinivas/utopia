# Flagship research: Live hub

Apps: `apps/live-hub.utopia.json` and its family (`-simple`, `-pro`, `-ai`, `-glance`, `-shared`), built from `specs/apps/live-hub*.spec.json`.

Method: rivals (WhatsApp, Signal, Telegram, Discord, Google Meet) judged on features widely listed for each; marks are Has / Can / Needs. Rival pages were not re-fetched in K23: marks are from the lane's prior knowledge, unverified.

## Gap list vs leaders
| Feature | Rivals | Live hub | Status |
|---|---|---|---|
| Rooms, replies, reactions, voice notes, photos, video clips | all | Has | |
| Voice and video calls, presence, location share | WhatsApp, Signal, Meet | Has | |
| Watch party | Discord, Meet | Has | |
| Unsend own message | WhatsApp, Signal, Telegram, Discord | Has (K23) | `unsend` action leaves a `kind: "deleted"` tombstone |
| Message search | all | Has (MSG1) | "Search this room" field filters the room by text or sender (`/ui/q`) |
| Edit sent message | Telegram, Discord, Signal | Has (K23) | `edit_msg` replaces text with the draft |
| End-to-end encryption claim | Signal, WhatsApp | Needs | depends on relay design, out of lane |

## Notes
- Unsend is a tombstone, not a delete: the action set has no delete op, and keeping the row lets relay sync converge without resurrecting the message.
- Only the sender sees the Unsend button (`from` equals `/ui/me`).
