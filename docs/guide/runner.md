---
title: Runner
summary: A small always-on program that keeps schedules and workflows going when no device is awake.
---

# Runner

The runner is a small program for a computer that stays on, such as a Raspberry Pi. Phones and browsers cannot run your schedules all the time. The runner can. It is for people who run their own relay and are comfortable with a terminal. Full steps: `packages/runner/README.md`.

## What it does

On a timer, it does what a phone does in the background:

- Runs app schedules that have come due.
- Lists every pass (time, ok or the error) under `utopia:runner:runs` in its data file, newest last, 200 kept, so you can see what ran while no device was awake.
- Checks workflow rules that watch a connector.
- Collects webhook posts your relay has queued for you.
- Sends a push to your phone when a rule fires.

On a phone the system decides when background work runs (Android about every 15 minutes, iPhone when it chooses, and only while Utopia is left open in the background). The runner is the answer to that limit: schedules and rules that must run on time run here. It reuses the same code as the app, and talks to your own relay. It is empty by default: with no relay set, it does nothing.

## Start it

You need Node, the project files, and your relay's address.

```sh
# one pass, to check it starts
UTOPIA_ONCE=1 UTOPIA_RELAY=https://relay.example npx tsx scripts/runner.mts

# stays up, a pass every 15 minutes
UTOPIA_RELAY=https://relay.example npx tsx scripts/runner.mts
```

To keep it running after a reboot, set it up as a service. `packages/runner/README.md` has a ready systemd file.

## Settings

Set these as environment variables, or in a JSON file named by `UTOPIA_RUNNER_CONFIG`.

| Name | Meaning | Default |
| --- | --- | --- |
| `UTOPIA_RELAY` | Your relay's address (the one in Settings → Storage) | none |
| `UTOPIA_APPS` | Comma list of app ids to run; empty means all | all |
| `UTOPIA_INTERVAL` | Seconds between passes | 900 |
| `UTOPIA_STORE` | Where it keeps its data file | `runner-data/store.json` |
| `UTOPIA_ONCE` | Run one pass, then stop | off |
| `UTOPIA_HEALTH_PORT` | Port for `/health` on 127.0.0.1; 0 is off | off |

## Security notes

- The data file holds your synced data, your relay setting, and your webhook and connector secrets. Treat it like a device. Keep it private, back it up, never commit it.
- The runner shares your sync code, so it can read your synced apps. Run it only on a machine you trust.
- Keep your relay and the runner private, for example on Tailscale.
- Push to a closed phone goes through Expo's push service. Only phones can receive it, and only if the build has a push project id. Without one, push is off.

## Docker

`docker/relay.Dockerfile`, `docker/runner.Dockerfile` and `docker/compose.yml` run the relay and the runner as an unprivileged user on a read-only filesystem. Data lives in a volume (`/data`). Each image has a health check on `/health`: the relay's own route, and the runner's, which answers on 127.0.0.1 only (`UTOPIA_HEALTH_PORT`; 200 after a good pass, 503 after a failed or missed one).

```sh
docker compose -f docker/compose.yml up -d
```

## Not finished

- Utopia's MCP server is not started by the runner yet. See [MCP](mcp.md).
- The runner can only do what runs without a screen: schedules, connector rules, webhooks, push. An app that needs a picker, camera or share sheet is refused, as it is on a phone.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| No: it is a separate program | No: run it on a Mac, Pi or server | Receives its pushes | Receives its pushes |

See [Background Runs](background-runs.md) for what each device does by itself.
