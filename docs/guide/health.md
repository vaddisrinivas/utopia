---
title: Health Data
summary: Let an app read your steps, sleep, heart rate, weight and workouts from Apple Health or Health Connect.
---

# Health Data

An app that has the **health** permission can read health numbers your phone already collects: sleep, heart rate, weight, distance, active energy, steps and workouts. Utopia only reads. It never writes to Apple Health or Health Connect.

## What apps can read

| Type | What you get |
| --- | --- |
| Steps | Steps per day |
| Distance | Metres walked or run per day |
| Sleep | Minutes asleep per day, counted on the day you woke up; being awake for under 3 hours doesn't split the night |
| Heart rate | Average beats per minute per day |
| Weight | Average weight in kg per day |
| Active energy | Calories burned from activity (kcal) per day |
| Workouts | Each workout: start, end, minutes and kind (such as running) |

An app can ask for 1 to 90 days. The default is today. Days with no heart rate or weight reading are left out. Days with no steps, distance, energy or sleep show 0. If a phone and a watch both log sleep, overlapping time is counted once.

Steps alone, for today, is a separate and simpler request. It uses the motion sensor on iPhone and Health Connect on Android.

## Allow an app to read it

1. Open an app that uses health data. Before you open it, Utopia's consent screen lists "Read health data you allow (sleep, heart rate, workouts…)".
2. When the app first asks for a type, your phone shows its own permission screen. Choose what to share.
3. To change it later, use Apple Health (**Sharing → Apps → Utopia**) on iPhone or iPad, or Health Connect on Android.

You can also switch an app's health access off in **Settings → Privacy**. The dashboard shows how often it was used this week.

### Android

- Health Connect is built into Android 14 and newer. On Android 11 to 13, install **Health Connect** from Google Play first.
- Android asks only once per type. If you said no, Utopia opens Health Connect's settings and says "Turn this on for Utopia in Health Connect, then try again".

### iPhone and iPad

- It uses Apple Health. On iPad you need iPadOS 17 or newer.
- Apple never tells an app if you refused. A refusal looks like no data, so an app may show empty results. Check **Apple Health → Sharing → Apps** if numbers are missing.

## Try it

Open **Settings → Phone features** and tap **Test** next to **Sleep, last 7 nights**. It shows what Utopia can read right now.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| No, a browser has no health data | No, the Mac app has no health data | Yes, Apple Health (iPad: iPadOS 17+) | Yes, Health Connect |

On web, the Mac app and Windows, a health request says "Health data isn't available here: only iPhone, iPad and Android phones have it".

## Check old entries

Some entries in Blood Pressure, Mood Check-in, Protein Tracker, Sleep Hygiene or Weight Trend marked "From Health steps" are step counts. Look through them and delete the ones that don't belong.

## Limits

- Read only: apps can't add or change health records.
- Utopia keeps nothing from Health except what an app saves in its own data.
- Only the seven types above. Blood pressure, nutrition and the like aren't available yet.
