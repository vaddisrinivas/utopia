---
title: Bots and Scripts
summary: Let a bot or script on another computer read and add to one shared app, through your relay, with no screen.
---

# Bots and Scripts

A bot or a script can be a member of one of your shared apps. It runs on another computer, such as a Raspberry Pi, with no screen. It reads the app's data and adds items to its lists through your relay. Your phones and computers get its changes on their next sync, the same way they get a person's.

The bot uses the `utopia` command. It joins through the app's share link, so it holds only that app's code. It never sees your sync code or your other apps.

## Set it up

1. On your phone or computer, open the app, then **Share**, and copy the share link.
2. On the bot's computer, in the Utopia project folder:

   ```sh
   npx tsx scripts/utopia.mts join '<share link>' --name Helper
   ```

3. Back in the app, open **Share**. Helper asks to join. Make it an **Editor** if it should add things, or leave it a **Viewer** to only read.

## One file, only Node

For a computer without the Utopia project, build the command into one file and copy it there:

```sh
npm run utopia:bundle
```

It writes `dist-cli/utopia.mjs`. Copy that one file to the other computer, which needs Node 22 or newer and nothing else, and run `node utopia.mjs apps` there.

## Commands

| Command | What it does |
| --- | --- |
| `utopia join '<link>' [--name N]` | Joins one shared app. It starts as a viewer. |
| `utopia apps` | The apps this bot shares, with its role. |
| `utopia sync [app]` | One round with the relay, for one app or all. |
| `utopia list <app> [list]` | The app's data, or one list in it. |
| `utopia add <app> <list> '<json>'` | Adds an item to a list. An `id` is made if it has none. |
| `utopia leave <app>` | Asks the owner to take the bot out. |

`utopia` is `npx tsx scripts/utopia.mts`, or `node utopia.mjs` for the one-file build. Every answer is one line of JSON. A request the bot may not make exits with code 2 and says why. A failure exits with 1.

```sh
utopia add food meals '{"name":"Dal and rice","kcal":520}'
utopia list habits habits
```

## Settings

| Name | Meaning | Default |
| --- | --- | --- |
| `UTOPIA_STORE` | The bot's data file | `utopia-data/store.json` |
| `UTOPIA_SECRETS` | Its share codes and keys, readable only by its user (0600) | `secrets.json` beside the store |

## What keeps it safe

- **One app only.** The bot joins through one app's share link. Your sync code and your other apps never reach it.
- **You choose what it may do.** It starts as a viewer. Its writes are signed with its own key, and your devices accept them only while it is an editor.
- **Nothing is lost.** Its additions merge like anyone's. If it and you change the same thing at once, both versions are kept and the clash goes to **Conflicts**. Each app keeps its history, so you can undo.
- **Offline is fine.** An item it adds while the relay can't be reached is saved on its computer and goes out on the next sync.
- **Take it out any time.** Remove it in the app's **Share** screen. The share moves to a new code, so it can't follow.
- **Treat its files like a device.** The data file and the secrets file hold that app's data and code. Keep them private, and never commit them.

## With a home server

On a home server with Docker, run the command in the runner's image, with its data in a volume and the secrets file mounted read-only. If an assistant drives it, put its calls behind an allow-list of actions (for example `utopia add food meals …` and `utopia list …`), and approve writes in the assistant's own approval step.

## Not finished

- The bot adds items and reads. It can't change or remove an item yet.
- It checks that the list exists and the item is a JSON object, but not each field against the app's model.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| No: it runs on another computer | Run it on a Mac, Pi or server | Gets its changes | Gets its changes |

See [Sharing and roles](sharing.md) for roles, and the [always-on runner](runner.md) for schedules on a server.
