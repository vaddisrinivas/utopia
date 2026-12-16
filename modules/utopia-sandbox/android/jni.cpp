#include <jni.h>
#include "UtopiaSandbox.h"
// Called from UtopiaSandboxModule.kt with the JSI runtime pointer (appContext.jsRuntimePointer).
extern "C" JNIEXPORT void JNICALL Java_expo_modules_utopiasandbox_UtopiaSandboxModule_nativeInstall(JNIEnv *, jobject, jlong rt) {
  utopia::installSandbox(*reinterpret_cast<facebook::jsi::Runtime *>(rt));
}
