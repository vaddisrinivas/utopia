#!/bin/sh
# The device suite on a connected Android phone (E12): scripts/devices/phone.sh <serial from `adb devices`>
# Open Utopia on the phone first. Every step checks that Utopia is the app in front and stops if it isn't. It installs nothing, clears
# nothing, changes no setting, and never calls, texts or emails. It runs: the parity replay on /debug (only a build made with
# EXPO_PUBLIC_UTOPIA_DEBUG=1 has it; others fail that check), the shell screens saved to review/devices/phone-<model> for a look
# (your own data is on them: never compared or committed), and Settings › Phone features for location, battery and a test notification.
set -eu
[ $# -eq 1 ] || { echo "usage: scripts/devices/phone.sh <serial>   (adb devices lists it)"; exit 2; }
case "$1" in emulator-*) echo "$1 is an emulator: use npx tsx scripts/devices/android.mts"; exit 2 ;; esac
cd "$(dirname "$0")/../.."
exec npx tsx scripts/devices/android.mts --phone "$1"
