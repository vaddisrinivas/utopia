#!/bin/sh
# The device suite on a connected Android phone (E12): scripts/devices/phone.sh <serial from `adb devices`>
# Open Utopia on the phone first. Before each check the run makes sure Utopia is the app in front and stops if it isn't. It clears nothing,
# changes no setting, and never calls, texts or emails; Maestro adds its driver app for the run, removed when it ends. It runs: the parity
# replay on /debug (only a build made with EXPO_PUBLIC_UTOPIA_DEBUG=1 has it; others fail that check), the shell screens saved to
# review/devices/phone-<model> for a look (your own data is on them: never compared or committed), and Settings › Phone features for
# location, battery and a test notification.
set -eu
[ $# -eq 1 ] || { echo "usage: scripts/devices/phone.sh <serial>   (adb devices lists it)"; exit 2; }
case "$1" in emulator-*) echo "$1 is an emulator: use scripts/devices/android.sh"; exit 2 ;; esac
exec "$(dirname "$0")/android.sh" --phone "$1"
