// The watch's engine (ADR 0074, ADR 0071): quickjs-ng, interpreter only, built into the watch target as one unit from the vendored sources
// (modules/utopia-sandbox/vendor/quickjs-ng), plus a tiny C API Swift calls with plain strings (no JSI on the watch, no bridging header).
#define CONFIG_VERSION "ng"
#include "../../../modules/utopia-sandbox/vendor/quickjs-ng/cutils.c"
#include "../../../modules/utopia-sandbox/vendor/quickjs-ng/libunicode.c"
#include "../../../modules/utopia-sandbox/vendor/quickjs-ng/libregexp.c"
#include "../../../modules/utopia-sandbox/vendor/quickjs-ng/xsum.c"
#include "../../../modules/utopia-sandbox/vendor/quickjs-ng/quickjs.c"
#include <stdlib.h>
#include <string.h>
#include <time.h>

// What the watch gives the runtime (storage get/set, clock, network): one callback, op + two strings in, a malloc'd string (or NULL) out.
typedef char *(*uw_host_fn)(const char *op, const char *a, const char *b);
typedef struct { JSRuntime *rt; JSContext *ctx; uw_host_fn host; } uw;
static uw *current; // one runtime at a time: the callbacks below have no other way to find it

static JSValue h_call(JSContext *c, const char *op, JSValueConst a, JSValueConst b) {
  const char *sa = JS_IsUndefined(a) ? NULL : JS_ToCString(c, a), *sb = JS_IsUndefined(b) ? NULL : JS_ToCString(c, b);
  char *r = current->host(op, sa ? sa : "", sb ? sb : "");
  if (sa) JS_FreeCString(c, sa);
  if (sb) JS_FreeCString(c, sb);
  if (!r) return JS_NULL;
  JSValue v = JS_NewString(c, r);
  free(r);
  return v;
}
static JSValue h_get(JSContext *c, JSValueConst t, int n, JSValueConst *v) { return h_call(c, "get", v[0], JS_UNDEFINED); }
static JSValue h_set(JSContext *c, JSValueConst t, int n, JSValueConst *v) { JSValue r = h_call(c, "set", v[0], v[1]); JS_FreeValue(c, r); return JS_UNDEFINED; }
static JSValue h_now(JSContext *c, JSValueConst t, int n, JSValueConst *v) { return JS_NewFloat64(c, ({ struct timespec ts; clock_gettime(CLOCK_REALTIME, &ts); (double)ts.tv_sec * 1000.0 + (double)(ts.tv_nsec / 1000000); })); }
static JSValue h_random(JSContext *c, JSValueConst t, int n, JSValueConst *v) { return JS_NewFloat64(c, (double)arc4random() / 4294967296.0); }
static JSValue h_zone(JSContext *c, JSValueConst t, int n, JSValueConst *v) { return h_call(c, "zone", JS_UNDEFINED, JS_UNDEFINED); }
static JSValue h_fetch(JSContext *c, JSValueConst t, int n, JSValueConst *v) { JSValue r = h_call(c, "fetch", v[0], v[1]); JS_FreeValue(c, r); return JS_UNDEFINED; }


/** Starts a runtime with a 24 MB heap and a 512 KB stack, the host functions in `host`, and the interrupt off. */
uw *uw_open(uw_host_fn host) {
  uw *w = calloc(1, sizeof(uw));
  w->host = host;
  w->rt = JS_NewRuntime();
  JS_SetMemoryLimit(w->rt, 24 * 1024 * 1024);
  JS_SetMaxStackSize(w->rt, 512 * 1024);
  w->ctx = JS_NewContext(w->rt);
  current = w;
  JSContext *c = w->ctx;
  JSValue g = JS_GetGlobalObject(c), h = JS_NewObject(c);
  JS_SetPropertyStr(c, h, "get", JS_NewCFunction(c, h_get, "get", 1));
  JS_SetPropertyStr(c, h, "set", JS_NewCFunction(c, h_set, "set", 2));
  JS_SetPropertyStr(c, h, "now", JS_NewCFunction(c, h_now, "now", 0));
  JS_SetPropertyStr(c, h, "random", JS_NewCFunction(c, h_random, "random", 0));
  JS_SetPropertyStr(c, h, "fetch", JS_NewCFunction(c, h_fetch, "fetch", 2));
  JS_SetPropertyStr(c, h, "zone", JS_NewCFunction(c, h_zone, "zone", 0));
  JS_SetPropertyStr(c, g, "host", h);
  JS_FreeValue(c, g);
  return w;
}

static char *failure(JSContext *c) {
  JSValue e = JS_GetException(c);
  const char *m = JS_ToCString(c, e);
  char *r = strdup(m ? m : "error");
  if (m) JS_FreeCString(c, m);
  JS_FreeValue(c, e);
  return r;
}
static void pump(uw *w) { JSContext *c1; while (JS_ExecutePendingJob(w->rt, &c1) > 0) {} }

/** Loads a script (the runtime bundle). NULL when it ran, else the error (malloc'd). */
char *uw_load(uw *w, const char *src, const char *name) {
  JSValue r = JS_Eval(w->ctx, src, strlen(src), name, JS_EVAL_TYPE_GLOBAL);
  pump(w);
  if (JS_IsException(r)) return failure(w->ctx);
  JS_FreeValue(w->ctx, r);
  return NULL;
}

/** utopiaWatch[fn](a, b) with string arguments; the result as a string. A promise is run to its end; "!pending" if it waits on the network, "!error: ..." on a throw. */
char *uw_call(uw *w, const char *fn, const char *a, const char *b) {
  JSContext *c = w->ctx;
  current = w;
  JSValue g = JS_GetGlobalObject(c), ns = JS_GetPropertyStr(c, g, "utopiaWatch"), f = JS_GetPropertyStr(c, ns, fn);
  JSValue args[2] = { JS_NewString(c, a ? a : ""), JS_NewString(c, b ? b : "") };
  JSValue r = JS_Call(c, f, ns, 2, args);
  JS_FreeValue(c, args[0]); JS_FreeValue(c, args[1]); JS_FreeValue(c, f); JS_FreeValue(c, ns); JS_FreeValue(c, g);
  pump(w);
  if (JS_IsException(r)) { char *e = failure(c); char *o = malloc(strlen(e) + 8); strcpy(o, "!error: "); strcat(o, e); free(e); return o; }
  if (JS_IsPromise(r)) {
    JSPromiseStateEnum s = JS_PromiseState(c, r);
    if (s == JS_PROMISE_PENDING) { JS_FreeValue(c, r); return strdup("!pending"); }
    JSValue v = JS_PromiseResult(c, r);
    JS_FreeValue(c, r);
    r = v;
    if (s == JS_PROMISE_REJECTED) { const char *m = JS_ToCString(c, r); char *o = malloc(strlen(m ? m : "") + 8); strcpy(o, "!error: "); strcat(o, m ? m : ""); if (m) JS_FreeCString(c, m); JS_FreeValue(c, r); return o; }
  }
  const char *s = JS_ToCString(c, r);
  char *out = strdup(s ? s : "");
  if (s) JS_FreeCString(c, s);
  JS_FreeValue(c, r);
  return out;
}

void uw_free(char *s) { free(s); }
void uw_close(uw *w) { JS_FreeContext(w->ctx); JS_FreeRuntime(w->rt); free(w); }
