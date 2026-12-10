---
title: Devices
summary: Try phone features, switch off what an app can use, read diagnostics, and see what works where.
---

# Devices

Apps can use your device's features: camera, location, reminders, and more. You decide which apps may. This page covers the Settings sections that show and test them, and what works on which device.

## Phone features

Settings → Phone features lists every feature apps can use, such as camera and photos, QR scan, dictation, GPS, compass, steps, battery, reminders, calendar events, contacts, Face ID or fingerprint, files, share, speak, haptics, NFC, health, print, PDF and brightness.

Tap **Test** next to one to try it for real. A tick shows what it returned. A cross shows why it failed, for example "Compass isn't available here". A feature that does not work on your device says so plainly.

Testing a reminder sets one for 5 seconds from now, then daily. Use **Cancel the daily reminder** to stop it.

## Switch off what an app can use

An app must say which features it needs. You approve them when you install it. Later you can change your mind.

- Settings → Privacy: each app has a switch per feature ("Can use Camera"), plus **Revoke**.
- Settings → Privacy: the same switches, what each app used this week, and its recent calls to outside services.

A switched-off feature is refused when the app tries it. Switches are per device and are not synced.

## Diagnostics

Settings → Diagnostics lists the last problems on this device, newest first. It keeps up to 300 lines, with no data in them.

- **Refresh** reloads the list.
- **Copy diagnostics** copies the lines with app IDs, app versions and the build. It never copies your data or secrets. Paste it when you ask for help.

## What works where

Web means a browser. The Mac app is a web view with a small native layer.

| Feature | Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- | --- |
| Camera, photo, QR scan | Yes | Yes (macOS asks) | Yes | Yes |
| Location | Yes | Yes, but may not work yet | Yes | Yes |
| Compass, steps | No | No | Compass yes, steps yes | Yes |
| Reminders | While a tab is open | Yes, even closed | Yes, even closed | Yes, even closed |
| Face ID, fingerprint | No | No | Yes | Yes |
| Health data | No | No | Yes (Apple Health) | Yes (Health Connect) |
| NFC | Android Chrome only | No | Yes | Yes |
| Contacts | Where the browser allows | No | Yes | Yes |
| Read a code from a text | No | No | No (use the keyboard's suggestion) | Yes |
| Print, PDF | Yes | Yes | Yes | Yes |
| Share | Yes | Yes | Yes | Yes |
| Background runs | While open | While open | System-timed | About every 15 min |
| Keyboard shortcuts | Yes | Yes | No | No |
| Folder sync | Chrome or Edge | Not yet | Yes | Yes |
| Google Drive sync | Yes | Not yet | Not yet | Not yet |
| Drime | No | No | Yes | Yes |

The Mac app has no steps, contacts, NFC or health data. It opens `utopia://` links and `.utopia.json` files, and can print.

This table is from the code and design notes, not from testing every device. When a feature is not there, the app says so when it tries.

See also [Background Runs](background-runs.md) and [Storage](storage.md).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, with fewer features | Yes, with fewer features | Yes | Yes |
