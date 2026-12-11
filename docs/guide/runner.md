---
title: Runner
summary: A small always-on program that keeps schedules and workflows going when no device is awake.
---

# Runner

The runner is a small program for a computer that stays on, such as a Raspberry Pi. Phones and browsers cannot run your schedules all the time. The runner can. It is for people who run their own relay and are comfortable with a terminal. Full steps: `packages/runner/README.md`.

## What it does

On a timer, it does what a phone does in the background:

- Runs app schedules that have come due.
- Checks workflow rules that watch a connector.
- Collects webhook posts your relay has queued for you.
- Sends a push to your phone when a rule fires.

It reuses the same code as the app, and talks to your own relay. It is empty by default: with no relay set, it does nothing.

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

## Security notes

- The data file holds your synced data, your relay setting, and your webhook and connector secrets. Treat it like a device. Keep it private, back it up, never commit it.
- The runner shares your sync code, so it can read your synced apps. Run it only on a machine you trust.
- Keep your relay and the runner private, for example on Tailscale.
- Push to a closed phone goes through Expo's push service. Only phones can receive it, and only if the build has a push project id. Without one, push is off.

## Not finished

- The app's code uses phone modules that do not load in plain Node. Today the runner starts, then idles and says so in its log. It needs to run under the app's headless build. Check the log (`journalctl -u utopia-runner -f`) before relying on it.
- Utopia's MCP server is not started by the runner yet. See [MCP](mcp.md).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| No: it is a separate program | No: run it on a Mac, Pi or server | Receives its pushes | Receives its pushes |

See [Background Runs](background-runs.md) for what each device does by itself.
