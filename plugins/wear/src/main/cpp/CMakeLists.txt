# The watch's engine on Wear OS (ADR 0074, ADR 0071): the same quickjs-ng and C API the Apple Watch uses (targets/watch/engine/uw.c), plus the JNI door Kotlin calls.
# UTOPIA_ROOT is the repo (plugins/surfaces.js copies this folder into the android project, so the gradle file passes it).
cmake_minimum_required(VERSION 3.22)
project(uwjni C)
set(CMAKE_C_STANDARD 11)
add_library(uwjni SHARED uwjni.c ${UTOPIA_ROOT}/targets/watch/engine/uw.c)
target_compile_definitions(uwjni PRIVATE _GNU_SOURCE)
target_compile_options(uwjni PRIVATE -O2 -fvisibility=hidden -w)
target_link_libraries(uwjni log m)
