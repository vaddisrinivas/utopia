#!/usr/bin/env bash
# Compiles modules/utopia-ar/android's pure Kotlin (scene parse, audio maths, physics, room-frame store) with smoke/android/Smoke.kt and runs it on the JVM. Uses only what Gradle and the Android build
# already cache (Gradle's bundled Kotlin compiler, the org.json jar that mirrors Android's); adds nothing to the project.
#   modules/utopia-ar/smoke/run-android.sh [log file]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=${1:-$HOME/.cache/utopia-dd/NA/android-smoke.log}; dd=$HOME/.cache/utopia-dd/NA/android-smoke; mkdir -p "$dd"
lib=$(ls -d "$HOME"/.gradle/wrapper/dists/gradle-9.*-bin/*/gradle-9.*/lib | sort | tail -1)
json=$(ls "$HOME"/.gradle/caches/modules-2/files-2.1/org.json/json/*/*/json-*.jar | sort | tail -1)
kc=$(ls "$lib"/kotlin-compiler-embeddable-*.jar | head -1); ver=${kc##*-}; ver=${ver%.jar}
cp=$kc:$lib/kotlin-stdlib-$ver.jar:$lib/kotlin-script-runtime-$ver.jar:$lib/kotlin-reflect-$ver.jar:$lib/kotlin-daemon-embeddable-$ver.jar:$(find "$lib" -maxdepth 1 \( -name 'trove4j-*.jar' -o -name 'annotations-*.jar' -o -name 'kotlinx-coroutines-core-jvm-*.jar' \) | paste -sd: -)
src=$here/../android/src/main/java/expo/modules/utopiaar
java -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$lib/kotlin-stdlib-$ver.jar:$json" -d "$dd/classes" \
  "$src/ArScene.kt" "$src/ArAudioMix.kt" "$src/ArPhysics.kt" "$src/ArWorldStore.kt" "$here/android/Smoke.kt" 2>&1 | { grep -v "^warning" || true; } | tail -20
set +e; java -cp "$dd/classes:$lib/kotlin-stdlib-$ver.jar:$json" SmokeKt "$here/scene.fixture.json" 2>&1 | tee "$out"; exit "${PIPESTATUS[0]}"
