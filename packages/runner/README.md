# Utopia runner (self-hosted, always-on)

A small headless Node process you can leave running on a Raspberry Pi (or any always-on box). It keeps a phone's background
work going when no phone is awake:

- **app schedules** come due (`utopia.schedule`),
- `when: "connector"` workflow rules **poll their watch ops**,
- `when: "webhook"` rules **drain what the relay queued** for this device,
- firing rules **push** to the owner's device(s).

It does not reimplement any of that. It drives the exact same device code a phone runs in the background
(`packages/runner/background.ts` → `packages/runner/flows.ts` `runInBackground`), on a timer. It talks to **your relay**
(`scripts/relay.mts`) only through that device code — the runner holds no keys and reads no plaintext itself.

It is **empty by default**: with no config it sets no relay and drives nothing. You turn it on by pointing it at your relay.

## Configure

From environment variables, or a JSON file named by `UTOPIA_RUNNER_CONFIG`. Env wins over the file. Everything is optional.

| Env | File key | Meaning | Default |
|-----|----------|---------|---------|
| `UTOPIA_RELAY` | `relay` | Your relay base URL (same one in Settings → Storage) | `""` (none) |
| `UTOPIA_APPS` | `apps` | Comma-list of app ids to drive (empty = all in the store) | all |
| `UTOPIA_INTERVAL` | `interval` | Seconds between passes | `900` (15 min) |
| `UTOPIA_STORE` | `store` | Path to the runner's data file | `runner-data/store.json` |
| `UTOPIA_ONCE` | `once` | Run one pass then exit (cron-style) | `false` |

`runner-config.json`:

```json
{ "relay": "https://relay.yourdomain", "interval": 900, "apps": [] }
```

## Run

```sh
# one pass, to check it starts
UTOPIA_ONCE=1 UTOPIA_RELAY=https://relay.yourdomain npx tsx scripts/runner.mts

# stays up, a pass every 15 min
UTOPIA_RELAY=https://relay.yourdomain npx tsx scripts/runner.mts
```

### As a service on the Pi (systemd)

`/etc/systemd/system/utopia-runner.service`:

```ini
[Unit]
Description=Utopia always-on runner
After=network-online.target

[Service]
WorkingDirectory=/home/pi/utopia-next
Environment=UTOPIA_RUNNER_CONFIG=/home/pi/utopia-runner-config.json
ExecStart=/usr/bin/npx tsx scripts/runner.mts
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now utopia-runner
journalctl -u utopia-runner -f
```

Run the relay the same way if you host it on the same Pi (`npx tsx scripts/relay.mts`).

## The store, and keys

The device code keeps everything in a synchronous `localStorage`. On a phone that's SQLite, in a browser IndexedDB; on the Pi
the runner backs it with the single JSON file at `UTOPIA_STORE`. That file holds this device's synced data, its sync relay
setting, and its webhook/connector secrets. **Treat it like a device: keep it private, back it up, never commit it.**
`runner-data/` is for it; add it to your own ignore rules.

## Push from outside (N7)

The runner reaches a **closed phone** by sending an Expo push. The seam is `packages/runner/push.ts`:

- `PushSender` — the one method: `send({ title, body, data })`.
- `expoPush({ tokens, forget, … })` — the real sender: POSTs each push to Expo's push service (`https://exp.host/--/api/v2/push/send`)
  for every device token the synced store holds. With no token yet it logs, exactly like `logSender` — so a runner with no phone
  paired loses nothing. A token Expo reports gone (`DeviceNotRegistered`) is dropped from the store, so the next sync forgets it.
- `pushNative(sender)` — adapts a firing rule's `native("notify" | "speak", …)` into a `send()`.
- `logSender` — the fallback used until a token exists.

**Where the tokens come from.** On a phone, Settings registers an Expo push token (`registerPush()` in `src/utopia/device.ts`)
and keeps it in the end-to-end-encrypted sync snapshot (`library.push`, localStorage key `utopia:push`). The runner shares the
sync code, so after a sync its store holds every device's token; `scripts/runner.mts` reads them straight from `utopia:push`.
The relay never sees a token.

**Phones only.** Expo push reaches iOS/Android. The **web** uses its own in-app / service-worker notifications (`reminders.ts`),
not push. A **Mac/Windows** runner can push *to* the owner's phones but cannot be pushed to itself. Push needs an EAS project id
(`app.json` `extra.eas.projectId`), empty by default (O3): without one, `registerPush()` says push is off rather than throwing.

**After-landing integration.** `scripts/runner.mts` builds `pushNative(expoPush(...))` and keeps it ready as `toPush`. It loads
the device background path through a guard, because the app's native modules (`expo-*`) don't resolve under a bare `node`/`tsx`
on a Pi — run the runner under the app's headless build (the same module stubs the app uses off-device) so those imports resolve,
and have that build route the device's `native` to `toPush`. Tapping a push can open the app or run a P8 action link, gated by
the SAME per-app "Links can run actions" switch (off by default) — wire `startPushTaps()` (`packages/native/pushTaps.ts`) next to
`startReminders()` in the root layout. The loop, config, store, the sender, the token registry and the tap handler are complete
and tested (`test/runner.test.ts`, `test/push.test.ts`, `test/pushtaps.test.ts`).
