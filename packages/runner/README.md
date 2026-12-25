# Utopia runner (self-hosted, always-on)

A small headless Node process you can leave running on a Raspberry Pi (or any always-on box). It keeps a phone's background
work going when no phone is awake:

- **app schedules** come due (`utopia.schedule`),
- `when: "connector"` workflow rules **poll their watch ops**,
- `when: "webhook"` rules **drain what the relay queued** for this device,
- firing rules **push** to the owner's device(s).

It does not reimplement any of that. It drives the exact same device code a phone runs in the background
(`packages/runner/background.ts` → `packages/runner/flows.ts` `runSchedules`, `checkToEnd`), on a timer. It talks to **your relay**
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

**Where the tokens come from.** On a phone, Settings registers an Expo push token (`registerPush()` in `packages/device/device.ts`)
and keeps it in the end-to-end-encrypted sync snapshot (`library.push`, localStorage key `utopia:push`). The runner shares the
sync code, so after a sync its store holds every device's token; `scripts/runner.mts` reads them straight from `utopia:push`.
The relay never sees a token.

**Phones only.** Expo push reaches iOS/Android. The **web** uses its own in-app / service-worker notifications (`reminders.ts`),
not push. A **Mac/Windows** runner can push *to* the owner's phones but cannot be pushed to itself. Push needs an EAS project id
(`app.json` `extra.eas.projectId`), empty by default (O3): without one, `registerPush()` says push is off rather than throwing.

**Integration.** `scripts/runner.mts` builds `pushNative(expoPush(...))` and keeps it ready as `toPush`. The app's phone-only packages (`expo-*`,
`react-native`) resolve to stand-ins in plain Node (`node-register.mjs`, `stub.cjs`; the same stubs the tests use), so the device background
path loads under `tsx` with no separate build. A pass that fails counts as a failure (see `/health`). Tapping a push can open the app or run a P8 action
link, gated by the SAME per-app "Links can run actions" switch (off by default). The loop, config, store, health, the sender and the token registry are tested
(`test/runner.test.ts`, `test/push.test.ts`, `test/pushtaps.test.ts`).

## Health and Docker

`UTOPIA_HEALTH_PORT` serves `GET /health` on 127.0.0.1: 200 while passes run on time and the last one worked, else 503. `docker/runner.Dockerfile` and
`docker/relay.Dockerfile` use it as the HEALTHCHECK; data is the `/data` volume; both run as `node` on a read-only root. `docker/compose.yml` runs the pair.
The store saves by writing a new file and renaming it over the old one; a file it can't read is kept as `<file>.corrupt`, never overwritten.

## Pipelines

`packages/runner/pipeline.ts` runs tool steps in order with typed hand-offs (each step names a guard for its input and result), progress, cancel (an `AbortSignal`), run history (last 50) and resume after a restart (`interrupted()`, then `runPipeline(name, steps, input, { resume: id })`). It is a layer workflows call, not a second engine: no triggers or consent here. Steps get a copy of their input; the saved run keeps the original, so cancel or failure loses nothing. An outside send goes through `ctx.once(key, send)`: a done-marker is saved, and `send` receives `<runId>:<key>` to pass on as an idempotency key, so a retry or resume never sends twice (a crash between the send and its marker can repeat one send; the key lets the other end drop it). Tests: `test/pipeline.test.ts`.

## The runner as one of your devices (jobs on "my machine")

The runner joins your device ring like a phone does (`packages/runner/node.ts`; no new keys, no new relay endpoint):

```sh
UTOPIA_RELAY=https://relay.yourdomain npx tsx scripts/runner.mts pair <your sync code>   # prints "Waiting ... code 123-456"
# on a phone: Settings > Devices, compare the code, Approve. Then run it again: "Paired".
UTOPIA_RELAY=https://relay.yourdomain UTOPIA_INTERVAL=120 npx tsx scripts/runner.mts     # now takes jobs
```

- Its device state (its secret key and the content key once approved) is one entry, `utopia:runner:ring`, in the data file at `UTOPIA_STORE`; it is never printed. The code can also come from `UTOPIA_CODE`. Needs device keys on (Settings > Devices).
- Each pass it follows the ring, publishes its descriptor (role `node`, surface `headless`, platform from the OS, cores and memory), drains its own mailbox, runs each job through the action engine (caller `job`) and sends a sealed reply. A letter that is not sealed for it, not from a device in the ring, changed, or past its deadline is refused and logged. `/health` shows `jobs`: queued, running and dead letters.
- A sender picks it with `nodes(state)` (`packages/sync/jobs.ts`, devices whose descriptor has role `node`) and `send(state, mail, id, job)`. Settings > Devices shows "Takes jobs" on those lines.
- **Mailbox lifetime.** The relay drops a mailbox letter after 15 minutes idle, so a job sent to an offline or slow runner can be lost. The runner only polls every `UTOPIA_INTERVAL` seconds (default 900): set it under 10 minutes (120 is fine) when it takes jobs. A sender that needs the job to happen sends it again with the same `key` (`Job.key`, the idempotency key) on its next sync round; if the first one did arrive, the repeat runs nothing.
- **Agent Run on a runner.** `sendExec(send, tokenFor)` (`packages/runner/agents.ts`) is an `Exec` for `runAgent` that sends each tool as a job with a capability token for that tool, so the queue above accepts it (a job with no token is refused). The ledger records "Sent to the runner"; the result comes back as the sealed reply.
