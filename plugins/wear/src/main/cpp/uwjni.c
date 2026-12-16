// Kotlin's door to the watch engine (targets/watch/engine/uw.c): strings cross as UTF-8 byte arrays (JNI's own string form is not UTF-8 for emoji).
// One runtime at a time, always called from the same thread (the app's main thread), so the host callback finds its Java object in a static.
#include <jni.h>
#include <stdlib.h>
#include <string.h>

typedef char *(*uw_host_fn)(const char *op, const char *a, const char *b);
void *uw_open(uw_host_fn host);
char *uw_load(void *w, const char *src, const char *name);
char *uw_call(void *w, const char *fn, const char *a, const char *b);
void uw_free(char *s);

static JavaVM *vm;
static jobject host_obj;
static jmethodID host_op;

static jbyteArray bytes(JNIEnv *e, const char *s) {
  size_t n = strlen(s);
  jbyteArray a = (*e)->NewByteArray(e, (jsize)n);
  (*e)->SetByteArrayRegion(e, a, 0, (jsize)n, (const jbyte *)s);
  return a;
}
static char *cstr(JNIEnv *e, jbyteArray a) {
  jsize n = a ? (*e)->GetArrayLength(e, a) : 0;
  char *s = malloc((size_t)n + 1);
  if (n) (*e)->GetByteArrayRegion(e, a, 0, n, (jbyte *)s);
  s[n] = 0;
  return s;
}

static char *host(const char *op, const char *a, const char *b) {
  JNIEnv *e;
  if ((*vm)->GetEnv(vm, (void **)&e, JNI_VERSION_1_6) != JNI_OK) return NULL;
  jbyteArray o = bytes(e, op), x = bytes(e, a), y = bytes(e, b);
  jbyteArray r = (jbyteArray)(*e)->CallObjectMethod(e, host_obj, host_op, o, x, y);
  (*e)->DeleteLocalRef(e, o); (*e)->DeleteLocalRef(e, x); (*e)->DeleteLocalRef(e, y);
  if ((*e)->ExceptionCheck(e)) { (*e)->ExceptionClear(e); return NULL; }
  if (!r) return NULL;
  char *s = cstr(e, r);
  (*e)->DeleteLocalRef(e, r);
  return s; // the engine frees it
}

JNIEXPORT jlong JNICALL Java_dev_utopia_wear_Engine_open(JNIEnv *e, jclass c, jobject h) {
  (*e)->GetJavaVM(e, &vm);
  host_obj = (*e)->NewGlobalRef(e, h);
  host_op = (*e)->GetMethodID(e, (*e)->GetObjectClass(e, h), "op", "([B[B[B)[B");
  return (jlong)(intptr_t)uw_open(host);
}

static jbyteArray out(JNIEnv *e, char *r) {
  if (!r) return NULL;
  jbyteArray a = bytes(e, r);
  uw_free(r);
  return a;
}

JNIEXPORT jbyteArray JNICALL Java_dev_utopia_wear_Engine_load(JNIEnv *e, jclass c, jlong w, jbyteArray src, jbyteArray name) {
  char *s = cstr(e, src), *n = cstr(e, name);
  char *r = uw_load((void *)(intptr_t)w, s, n);
  free(s); free(n);
  return out(e, r);
}

JNIEXPORT jbyteArray JNICALL Java_dev_utopia_wear_Engine_call(JNIEnv *e, jclass c, jlong w, jbyteArray fn, jbyteArray a, jbyteArray b) {
  char *f = cstr(e, fn), *x = cstr(e, a), *y = cstr(e, b);
  char *r = uw_call((void *)(intptr_t)w, f, x, y);
  free(f); free(x); free(y);
  return out(e, r);
}
