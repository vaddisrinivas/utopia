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
| Location | Yes | Yes (CoreLocation) | Yes | Yes |
| Compass, steps | No | No | Compass yes, steps yes | Yes |
| Reminders | While a tab is open | Yes, even closed | Yes, even closed | Yes, even closed |
| Face ID, fingerprint | No | Touch ID or login password | Yes | Yes |
| Health data | No | No | Yes (Apple Health) | Yes (Health Connect) |
| NFC | Android Chrome only | No | Yes | Yes |
| Bluetooth LE devices | Chrome or Edge | Yes (CoreBluetooth) | Yes | Yes |
| USB serial devices | Chrome or Edge | No | No | No |
| Contacts | Where the browser allows | Yes (pick one) | Yes | Yes |
| Read a code from a text | No | No | No (use the keyboard's suggestion) | Yes |
| Text from a photo | Chrome with its text reader on | Yes (Apple Vision) | Yes (Apple Vision) | Yes (ML Kit) |
| Print, PDF | Yes | Yes | Yes | Yes |
| Share | Yes | Yes | Yes | Yes |
| Background runs | While open | While open | System-timed | About every 15 min |
| Keyboard shortcuts | Yes | Yes | No | No |
| Folder sync | Chrome or Edge | Not yet | Yes | Yes |
| Google Drive sync | Yes | Not yet | Not yet | Not yet |
| Drime | No | No | Yes | Yes |

The Mac app has no steps, NFC or health data. It opens `utopia://` links and `.utopia.json`, `.utopia.yaml` and `.utopia.yml` files, and can print.

### Every device op on the Mac

The Mac app answers these natively (one small handler each in `desktop/mac/ops`); the page asks the app first, so an older app that lacks one falls back to what the web view does. "Web view" means the page's own browser features, with macOS asking once.

| Op | Mac | How / why not |
| --- | --- | --- |
| `notify`, `badge` | Yes | System notifications held while the app is closed; the Dock icon badge |
| `location`, `address` | Yes | CoreLocation, and the geocoder for the street address |
| `heading`, `steps`, `motion`, `pressure`, `health`, `nfc`, `smsCode`, `call`, `sms` | No | A Mac has no compass, motion sensors, barometer, health data, NFC or phone. The app says so |
| `pickImage`, `scan`, `pickVideo`, `record` | Yes | The web view's camera and microphone, behind Utopia's check and macOS's prompt |
| `dictate` | Web view | The browser's speech recognition, where macOS dictation is on |
| `speak` | Yes | The system voice |
| `clipboard`, `paste` | Yes | The system pasteboard |
| `battery` | Yes | Laptops (IOKit); a desktop Mac says there is none |
| `bleScan`, `bleConnect`, `bleRead`, `bleWrite`, `bleSubscribe`, `bleDisconnect` | Yes | CoreBluetooth; no chooser, the app lists devices itself |
| `pickContact` | Yes | The system contact popover |
| `events`, `addEvent` | Yes | EventKit, after macOS asks (repeat rules are not read or written yet) |
| `unlock`, the app lock | Yes | Touch ID, or the login password |
| `share` | Yes | The system share menu. `shareFile` and `pdf` use the web view's downloads |
| `print` | Yes | The print panel as a sheet |
| `pickFile`, saving files | Yes | The web view's open panel, and downloads to a save panel |
| `haptic` | Yes | A trackpad tap; nothing on other mice |
| `awake` | Yes | Keeps the display on |
| `ocr` | Yes | Apple Vision |
| `settings`, `device` | Yes | System Settings; the Mac model and macOS version |
| `openUrl`, `navigate` | Web view | Opens in the default browser |
| `brightness` | No | The system controls it |
| `network`, `locale` | Web view | The page already knows |
| Search index | Yes | Spotlight (the `spotlight` op); the page hands it the same index phones get |
| Secrets | Ready | The `secretGet`, `secretSet`, `secretDel` ops keep values in the Keychain; the page does not use them yet |
| Open at login | Ready | The `loginItem` op; no Settings switch yet |
| `utopia://` links, `.utopia.json` | Yes | Registered with macOS |

Not here yet: Reminders-list access, folder sync, Google sign-in in the app.

## Bluetooth and USB serial

An app with the **bluetooth** permission can find, connect to and talk to Bluetooth LE devices: a heart-rate strap, a lamp, a sensor. It can read and write a characteristic and get its notifications. An app only reaches devices it connected itself, and only while Utopia is open.

- **Phones:** Android asks for "Nearby devices" the first time; iPhone asks for Bluetooth. Turn Bluetooth on first.
- **Browsers:** Chrome and Edge show their own chooser, where you pick the device. Safari and Firefox have no Web Bluetooth, and the Mac app doesn't have it yet: the app says "Bluetooth isn't available here".

An app with the **serial** permission can open a USB serial port (a microcontroller, a GPS puck, a printer's console) in Chrome or Edge, where you pick the port. iPhone, iPad and Android have no way to do this yet, and the app says so.

Both ask you at the screen: finding a device and opening a port can't run from a schedule or a link. App makers: see [native ops](../reference/native.md).

This table is from the code and design notes, not from testing every device. When a feature is not there, the app says so when it tries.

See also [Background Runs](background-runs.md) and [Storage](storage.md).

## Watch, TV and car (Android)

The Android build also runs on a Wear OS watch, an Android TV or Google TV, and in Android Auto. Apple Watch, Apple TV and CarPlay come later.

### Wear OS watch

A small watch app that shows your day. It needs Utopia on the paired phone: the phone sends what to show and does every change.

- **Tile**: how many items are left today and the first three. Tap to open the list, or **Speak**.
- **Complication**: the count left today, on any watch face slot that takes short text.
- **List**: today's items (tap one to check it off), then each pinned app's numbers and its quick actions, like **Water up** or **Start timer**.
- **Speak**: say "add milk to groceries" to add to a list. Anything else goes to the assistant, and the answer shows on the watch.

Today's items are open items dated today or earlier, plus unchecked to-dos, from every app (not one that is locked and closed). The numbers and quick actions are your pinned apps', or, with none pinned, those of the apps with something today. Checking off or running an action needs the app opened and allowed once, as with Siri. The watch keeps the last list it got, so the tile still shows it when the phone is away. Utopia must have run on the phone since it started; if not, the watch says "Open Utopia on your phone once".

The watch app is a separate install with the same app id and signing key as the phone app. A store listing ships both.

### Android TV and Google TV

The same app, in the TV launcher with its own banner. Move with the remote's arrows and press the centre button to tap. The screen uses the wide layout, like a tablet. A TV has no camera, GPS, NFC or touch screen, so the install doesn't require them. Features that need them say so when an app tries.

### Android Auto

A driver-safe screen made only of the car's own list and message templates:

- **Today**: your items; tap one to check it off. Below them, your pinned apps' quick actions.
- **Speaker button**: reads today's items through the car's speakers.
- **Say**: type or dictate with the car's keyboard while parked. "Add milk to groceries" adds; anything else asks the assistant and reads the answer out.
- While driving, use "Hey Google, add milk to Groceries in Utopia" (see [Voice](voice.md)).

No Android Auto category fits notes and lists, so the Play Store won't list Utopia for cars. It shows up when Android Auto's developer mode allows unknown sources.

### What's checked on emulators

| | Works | Not checked |
| --- | --- | --- |
| Wear OS 5 emulator | Tile, complication and list draw the glance; Speak opens the system speech input | Phone and watch talking: the emulators can't be paired without the companion app and a Google account |
| Android TV 14 emulator | Banner in the launcher, the app opens wide, arrows move focus, centre button taps | A real remote, Google TV's home row |
| Android Automotive 14 emulator | The car screens (the same Car App Library templates Android Auto draws) | Android Auto's head unit: the emulator's Android Auto is a stub until signed in to Google Play; dictation in a real car |

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, with fewer features | Yes, with fewer features | Yes | Yes |
