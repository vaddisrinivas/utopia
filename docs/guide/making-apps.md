---
title: Making Apps
summary: Describe an app in plain words, using your own AI key, a server, or any chatbot.
---

# Making Apps

You describe an app and Utopia builds it. You bring the AI: your own key, your own server, the browser's built-in model, or any chatbot you already use. Utopia has no AI of its own and no account.


![The Create screen](img/create.png)

![Settings → AI](img/settings-ai.png)

## Create an app

1. Tap **Create an app** on home (the plus button or the quick-actions row).
2. Describe what it should do, or tap an idea.
3. A live preview appears. Keep talking to change it: "add a weekly chart", "make it green".
4. Tap **Install** when it is right.

If you already have an app with that name, Utopia asks before replacing it.

## Add your AI

Settings → AI. Fill in what you have, then tap **Save & test**. Utopia sends one test message and shows the reply.

- **A key alone** picks the provider by its start: `sk-ant-` Claude, `AIza` Gemini, `sk-or-` OpenRouter, anything else OpenAI.
- **A server address** (under **More**): any OpenAI-style server. OpenRouter, LiteLLM, Ollama and LM Studio all work. Add its key if it needs one.
- **Model** (under **More**) is optional. A default is used if you leave it empty.
- **Use this browser's AI**: shown only in a browser that has one (Chrome's built-in model).

## No key? Use any chatbot

Tap **Use any chatbot instead** on the Create screen.

1. Describe the app, then **Copy prompt**.
2. Paste the prompt into any chatbot.
3. Paste its reply back and tap **Check reply**.
4. If there are problems, **Copy fix request** and paste it back to the chatbot.
5. **Install**.

This needs no key and no network from Utopia.

## Apps and workflows as YAML

Anywhere Utopia reads an app or a workflow, it reads JSON or YAML: **Discover → Paste link** (paste a link, a file address ending `.utopia.yaml` or `.utopia.json`, or the app's text), the file picker, a shared or opened file (`.utopia.yaml`, `.utopia.yml` or `.utopia.json`), and the dev tools (`npx tsx scripts/dev.mts app.utopia.yaml`, `scripts/format.mts`). YAML is easier to write and to read; JSON is what Utopia stores, shares and signs. Nothing changes for apps already in JSON.

Convert files in bulk with `npx tsx scripts/yaml.mts <files or folders>`: `.json` becomes `.yaml`, and `.yaml` or `.yml` becomes `.json`. Add `--to yaml` or `--to json` to choose, and `--out <folder>` to put the results elsewhere. Originals are never changed.

## The on-device model

In a browser that has a built-in model, Utopia can use it: free, private, offline. It is small. It can answer questions, chat, and make simple apps (a list, log, checklist or counter). It cannot change an existing app. The browser may download the model first.

Phones and the Mac app have no built-in model. Use a key, a server or a chatbot there.

## Where your key is kept

- iPhone, iPad: the Keychain. Android: the Keystore. Both stay on that device only.
- Web and Mac app: stored encrypted in the browser. Code running in that page could still read it.
- The key goes only to the server it belongs to. It is never in a backup, sync or exported file.

## An app's own options

Ask for options (a goal, a reminder time, a unit) and the app lists them in `utopia.settings`. They show up on the app's settings page, under its menu → **Settings**, the same way for every app. The app file guide under docs/developer has the fields.

## Change or improve an app

Open the app, open its menu, tap **Remix with AI**, and say what to change. This needs a key or server; the on-device model cannot change apps. When an app keeps failing, Settings → Apps shows **Repair with AI**.

Utopia keeps a copy of the old version in History before a remix replaces it.

## Cost and limits

Your AI provider bills you. Utopia limits how fast apps can use device features, so one app cannot run away. Each app is limited per minute:

| Call | Limit |
| --- | --- |
| Ask AI | 20 a minute, 200 a day |
| Fetch from the web | 60 a minute |
| Speak | 20 a minute |
| Notify | 10 a minute |

An app that goes over is told it is "doing that too often". Utopia does not show a running cost. Check your provider's dashboard.

### Size and run limits

Each refusal names the limit, your size and what to do. Limits are only ever raised, so an installed app keeps installing. A custom build can only tighten them (`limits` in a profile).

| What | Limit | When it is hit |
| --- | --- | --- |
| App file, starting data included | 4 MB | opening or sharing a file, link or address; split the app, or share a backup |
| One message from an embedded page | 1 MB | the page is told "too big to send at once"; save photos and recordings as files, or split the data |
| Photo or recording file | 25 MB each (larger files are sent in chunks) | travels through your Storage, never through the relay |
| A script's answer | 64 KB, 2 s | return a summary, not the whole list |
| Actions calling actions, nested ops | 24 deep | an action that calls itself |
| Steps in one action run | 5000, 4 s | a loop over a very long list: work in smaller batches |
| Actions in one app, functions in one app | 1000, 200 | only a warning in lint, not a refusal: split the app if it keeps growing |

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

The on-device model works only in a browser that has one. The Mac app and phones need a key, server or chatbot.
