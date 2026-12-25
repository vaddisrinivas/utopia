---
title: Cars
summary: What Utopia does in Android Auto, Android Automotive and CarPlay, why games wait until the car is parked, and the Back seat home for passengers.
---

# Cars

Each car platform fixes which kinds of app may run and what a driver may touch. Utopia uses only the kinds they list (ADR 0035 (`docs/decisions/0035-car.md`)). Nothing here lets a driver play a game.

| | Android Auto | Android Automotive OS | CarPlay |
| --- | --- | --- | --- |
| What it is | Your phone, shown on the car's screen | The car's own Android, with Google built in | Your iPhone, shown on the car's screen |
| Audio | Any audio link in any app's lists | The same | The same (audio entitlement) |
| Notifications read aloud | Yes, with a spoken reply | Not available (Google doesn't allow messaging apps there) | Tap one to hear it (communication entitlement, no spoken reply yet) |
| Saved places | Yes, any list with a latitude and longitude | Not yet | No (Apple has no place category for this app) |
| Today's items and quick actions | Yes | Yes (same screens) | Yes (Today tab) |
| Every app, from its own glance | Yes (grid, then pane or list) | Yes (same screens) | Yes (grid, then information) |
| Games and all your apps | Only in a build made for it (below) | Only in a build made for it; **parked only**, or a passenger's screen | Never |

## Use in cars

On Android, Utopia takes no part in the car until you ask: its car services are switched off, so Android Auto cannot list or start them, and no notification is posted for a car. Turn **Use in cars** on in **Settings > Modes** to get what is below. Turning it off again closes what a connected car has open (screens, player, audio focus).

iPhone needs no switch: CarPlay shows nothing of Utopia unless the build has Apple's entitlement ([CarPlay](#carplay)).

## Android Auto

With **Use in cars** on, Utopia shows as:

- **Media**: every audio link that any app holds in a list (a `.mp3`, `.m4a`, `.aac`, `.wav`, `.ogg`, `.opus` or `.flac` link). Browse and play from the car; only the car's own media screen and the system's media controls may, and only what is listed. It pauses for a call, and when the car or headphones disconnect. Audio is the one thing that may play while driving.
- **Messages**: new notes in your inbox are read aloud as messaging notifications. Say a reply and it goes to the assistant, as if you had asked Siri or Gemini. The first time Utopia runs, old notes are marked as seen, not read out.
- **Saved places**: any list whose rows have a name, a `lat` and a `lon` (or `lng`). Tap one for directions in the car's navigation app. Up to six at a time, which is the car's limit.
- **Today**: today's items and your pinned apps' quick actions, from the car's own list screens ([Devices](devices.md#android-auto)).
- **Your apps**: every app gets a car view from its own glance, with no code of its own: its name, its numbers (a ring shows as a percent), what is open, and its screen-free actions. A grid of apps opens a pane (one or two actions) or a list (more). The car's own limits cut the lists, lower while driving; nothing takes typing but **Say**, which the car's host turns off while moving.
- **Parked**: a normal build does not offer the whole app to the car. One built with `UTOPIA_CARS=1` is a parked app: on Android 15 or newer it can run on the car's screen while the car is still, and Android Auto closes it when the car moves.

Google lists apps in a car only from Google Play, and reviews them by category. Until it is listed, a phone in Android Auto's developer mode can show Utopia once "unknown sources" is allowed.

## Android Automotive OS

The same app, built for the car's own screen with `UTOPIA_CARS=1` (the phone build leaves this out: no game category, no car launcher, no car activity). It opens on **Back seat** ([below](#back-seat)).

- **Parked**: games and all apps work while the car's restrictions are off.
- **Locked while moving**: when the car says this screen may not be used (`CarUxRestrictions`), Utopia is replaced by a plain message and nothing under it keeps running. The car decides, per screen, never Utopia and never a setting. The car also blocks Utopia on its own, as it does for every app that isn't made for driving.
- **Passenger screen**: where the car has a second display and leaves it free, Utopia runs there and opens on Back seat.

## CarPlay

CarPlay has no games, and needs an Apple entitlement for the kind of app. Utopia builds as an **audio** app (the audio links above, in CarPlay's own Now Playing screen) or a **communication** app (your notifications, read aloud when tapped), as chosen when it is built. Build with `UTOPIA_CARPLAY=audio` or `UTOPIA_CARPLAY=communication` to add the entitlement. Without it the app still builds and runs, and CarPlay shows nothing of Utopia. The iPhone simulator can show CarPlay with the entitlement and without Apple's approval.

### Apps in the car

The same glance view feeds Android Auto's Car App Library templates (`GridTemplate`, `PaneTemplate`, `ListTemplate`, `MessageTemplate`; `modules/utopia-voice`, `CarGlance.kt`) and CarPlay's (`CPTabBarTemplate`, `CPListTemplate`, `CPGridTemplate`, `CPInformationTemplate`, `CPNowPlayingTemplate`; `plugins/car/UtopiaCarPlay.swift`). A tap runs the action in the action engine as the caller `car`, like a watch's. An action that deletes or removes something is never run from a car: the car says **On your phone**, and the phone asks. Words on the car's screens come in the person's language (`car.*` in the shell's strings).

Which templates a CarPlay app may use depends on its entitlement category; the owner confirms each in the CarPlay simulator once Apple grants one.

## Back seat

A home for passengers on phones, tablets and a car's screen: games first, **Host with friends** to make a room and share its link, then every app, all as large targets. Open it from the car icon on the home screen. On Android Automotive it is the first screen.

## What's checked

`UTOPIA_CARS=1 scripts/devices/android.sh --build` makes the build; then `npx tsx scripts/car-check.mts` boots the Android Automotive emulator with no window, installs the app, simulates park and drive through the car's own vehicle properties, and checks that Utopia is blocked while driving and works again when parked. Screenshots go to `review/car/`.
