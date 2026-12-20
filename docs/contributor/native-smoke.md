# Native smoke
`scripts/native-smoke.sh` runs `modules/utopia-ar/smoke/run-ios.sh` (swiftc for the iOS simulator SDK, run via `simctl spawn` on simulator `utopia-na-smoke`, shut down after) and `run-android.sh` (Kotlin on the JVM, no emulator). Logs: `~/.cache/utopia-shots/np-{ios,android}.log`; exit 0 and `ALL OK` = pass.
Covers: AR scene fixture decode, spatial audio maths, physics, world store. No harness yet: haptics/speak, media.trim, video bind, K10 accessor.
