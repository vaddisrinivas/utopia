// quickjs-ng sandbox as a JSI binding: installs globalThis.__utopiaSandbox (the NativeBinding in packages/runtime/wasm/native.ts). ADR 0071.
#pragma once
#include <jsi/jsi.h>
namespace utopia { void installSandbox(facebook::jsi::Runtime &rt); }
