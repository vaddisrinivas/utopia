// One JSRuntime + JSContext per sandbox: fresh realm, no `std`/`os` modules, no globals but `host.<name>` for the granted names.
// Limits: JS_SetMemoryLimit, JS_SetMaxStackSize, JS_SetInterruptHandler (CPU deadline per slice). Host calls return Promises that JS
// settles through settle(): the permission check is done in JS (makeDispatcher), never here.
#include "UtopiaSandbox.h"
#include <algorithm>
#include <chrono>
#include <map>
#include <memory>
#include <string>
#include <vector>
extern "C" {
#include "quickjs.h"
}
using namespace facebook::jsi;

namespace utopia {
static double nowMs() { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

struct Box {
  JSRuntime *rt = nullptr; JSContext *ctx = nullptr;
  double deadline = 1e300, timeoutMs = 1000; bool timedOut = false;
  std::shared_ptr<Function> hostCall; Runtime *js = nullptr;
  std::map<int, std::pair<JSValue, JSValue>> pending; int nextCid = 0;
  std::map<int, JSValue> waiting; int nextWait = 0; // result promises that need a host call answered first
  std::vector<std::string> names;
};
static std::map<int, std::unique_ptr<Box>> boxes; static int nextHandle = 0;

static std::string str(JSContext *c, JSValueConst v) { size_t n; const char *s = JS_ToCStringLen(c, &n, v); std::string r(s ? s : "", s ? n : 0); if (s) JS_FreeCString(c, s); return r; }
static std::string esc(const std::string &s) { std::string o = "\""; for (unsigned char ch : s) { if (ch == '"' || ch == '\\') { o += '\\'; o += ch; } else if (ch < 0x20) { char b[8]; snprintf(b, 8, "\\u%04x", ch); o += b; } else o += ch; } return o + "\""; }
static std::string errJson(Box *b, const char *kind, const std::string &msg) { return "{\"ok\":false,\"kind\":\"" + std::string(kind) + "\",\"e\":" + esc(msg) + "}"; }

// Every touch of the realm runs inside one: reading a value (toJSON, toString, a `then` getter) can run its code.
struct Slice {
  Box *b; double was;
  explicit Slice(Box *box) : b(box), was(box->deadline) { b->deadline = std::min(was, nowMs() + b->timeoutMs); }
  ~Slice() { b->deadline = was; }
};

static void pump(Box *b) { Slice s(b); JSContext *c; while (JS_ExecutePendingJob(b->rt, &c) > 0) if (nowMs() > b->deadline) { b->timedOut = true; break; } }

// The JSON of a result that is ready (takes `v`): a promise still pending here has nothing left that could settle it.
static std::string settled(Box *b, JSValue v) {
  JSContext *c = b->ctx;
  Slice slice(b);
  auto fail = [&](JSValue ex) { std::string m = str(c, ex); const char *kind = b->timedOut ? "timeout" : (m.find("out of memory") != std::string::npos ? "memory" : "script"); b->timedOut = false; JS_FreeValue(c, ex); return errJson(b, kind, m); };
  if (JS_IsException(v)) return fail(JS_GetException(c));
  if (JS_PromiseState(c, v) == JS_PROMISE_REJECTED) { JSValue r = JS_PromiseResult(c, v); JS_FreeValue(c, v); return fail(r); }
  if (JS_PromiseState(c, v) == JS_PROMISE_PENDING) {
    JS_FreeValue(c, v);
    bool late = b->timedOut; b->timedOut = false;
    return late ? errJson(b, "timeout", "interrupted") : errJson(b, "script", "result is a promise that nothing will settle");
  }
  JSValue r = JS_PromiseState(c, v) == JS_PROMISE_FULFILLED ? JS_PromiseResult(c, v) : JS_DupValue(c, v);
  JS_FreeValue(c, v);
  JSValue j = JS_JSONStringify(c, r, JS_UNDEFINED, JS_UNDEFINED); JS_FreeValue(c, r);
  if (JS_IsException(j)) return fail(JS_GetException(c));
  std::string s = JS_IsUndefined(j) ? "null" : str(c, j); JS_FreeValue(c, j);
  return "{\"ok\":true,\"v\":" + s + "}";
}

static bool waits(Box *b, JSValueConst v) { return !b->timedOut && !b->pending.empty() && JS_PromiseState(b->ctx, v) == JS_PROMISE_PENDING; }

// JSON result (a promise is awaited by pumping jobs). One that needs a host answer is kept, as {pending: id}: JS answers
// through settle() only after this returns, then reads it with result().
static std::string finish(Box *b, JSValue v) {
  if (JS_IsException(v)) return settled(b, v);
  pump(b);
  if (!waits(b, v)) return settled(b, v);
  int id = ++b->nextWait; b->waiting[id] = v;
  return "{\"ok\":true,\"pending\":" + std::to_string(id) + "}";
}

void installSandbox(Runtime &rt) {
  auto api = Object(rt);
  auto def = [&](const char *name, unsigned n, HostFunctionType f) { api.setProperty(rt, name, Function::createFromHostFunction(rt, PropNameID::forAscii(rt, name), n, std::move(f))); };

  def("create", 3, [](Runtime &rt, const Value &, const Value *a, size_t) -> Value {
    auto b = std::make_unique<Box>(); b->js = &rt;
    auto names = a[0].asObject(rt).asArray(rt); for (size_t i = 0; i < names.size(rt); i++) b->names.push_back(names.getValueAtIndex(rt, i).asString(rt).utf8(rt));
    auto L = a[1].asObject(rt);
    b->timeoutMs = L.getProperty(rt, "timeoutMs").asNumber();
    b->rt = JS_NewRuntime();
    JS_SetMemoryLimit(b->rt, (size_t)L.getProperty(rt, "memoryBytes").asNumber());
    JS_SetMaxStackSize(b->rt, (size_t)L.getProperty(rt, "stackBytes").asNumber());
    Box *raw = b.get();
    JS_SetInterruptHandler(b->rt, [](JSRuntime *, void *o) -> int { auto *x = (Box *)o; if (nowMs() > x->deadline) { x->timedOut = true; return 1; } return 0; }, raw);
    b->ctx = JS_NewContext(b->rt); // intrinsics only
    b->hostCall = std::make_shared<Function>(a[2].asObject(rt).asFunction(rt));
    JS_SetContextOpaque(b->ctx, raw);
    JSContext *c = b->ctx;
    JSValue host = JS_NewObject(c);
    for (size_t i = 0; i < b->names.size(); i++) {
      JSValue fn = JS_NewCFunctionData(c, [](JSContext *c, JSValueConst, int argc, JSValueConst *argv, int, JSValue *data) -> JSValue {
        Box *bx = (Box *)JS_GetContextOpaque(c);
        JSValue arr = JS_NewArray(c); for (int i = 0; i < argc; i++) JS_SetPropertyUint32(c, arr, i, JS_DupValue(c, argv[i]));
        JSValue js = JS_JSONStringify(c, arr, JS_UNDEFINED, JS_UNDEFINED); std::string args = JS_IsException(js) ? "[]" : str(c, js); JS_FreeValue(c, js); JS_FreeValue(c, arr);
        JSValue fns[2]; JSValue p = JS_NewPromiseCapability(c, fns); int cid = ++bx->nextCid; bx->pending[cid] = {fns[0], fns[1]};
        std::string name = str(c, data[0]);
        bx->hostCall->call(*bx->js, Value((double)cid), String::createFromUtf8(*bx->js, name), String::createFromUtf8(*bx->js, args));
        return p;
      }, 0, 0, 1, (JSValue[]){ JS_NewString(c, b->names[i].c_str()) });
      JS_SetPropertyStr(c, host, b->names[i].c_str(), fn);
    }
    JSValue g = JS_GetGlobalObject(c); JS_SetPropertyStr(c, g, "host", host); JS_FreeValue(c, g);
    int h = ++nextHandle; boxes[h] = std::move(b); return Value((double)h);
  });

  def("eval", 2, [](Runtime &rt, const Value &, const Value *a, size_t) -> Value {
    Box *b = boxes.at((int)a[0].asNumber()).get(); std::string code = a[1].asString(rt).utf8(rt);
    b->deadline = nowMs() + b->timeoutMs; JSValue v = JS_Eval(b->ctx, code.c_str(), code.size(), "sandbox.js", JS_EVAL_TYPE_GLOBAL); b->deadline = 1e300;
    return String::createFromUtf8(rt, finish(b, v));
  });
  def("call", 3, [](Runtime &rt, const Value &, const Value *a, size_t) -> Value {
    Box *b = boxes.at((int)a[0].asNumber()).get(); JSContext *c = b->ctx; std::string fn = a[1].asString(rt).utf8(rt), args = a[2].asString(rt).utf8(rt);
    JSValue g = JS_GetGlobalObject(c), f = JS_GetPropertyStr(c, g, fn.c_str()), arr = JS_ParseJSON(c, args.c_str(), args.size(), "args"); JS_FreeValue(c, g);
    JSValue v = JS_UNDEFINED;
    if (!JS_IsFunction(c, f)) { JS_ThrowTypeError(c, "%s is not a function", fn.c_str()); v = JS_EXCEPTION; }
    else if (JS_IsException(arr)) v = JS_EXCEPTION;
    else {
      uint32_t n = 0; JSValue len = JS_GetPropertyStr(c, arr, "length"); JS_ToUint32(c, &n, len); JS_FreeValue(c, len);
      std::vector<JSValue> av(n); for (uint32_t i = 0; i < n; i++) av[i] = JS_GetPropertyUint32(c, arr, i);
      b->deadline = nowMs() + b->timeoutMs; v = JS_Call(c, f, JS_UNDEFINED, (int)n, av.data()); b->deadline = 1e300;
      for (auto &x : av) JS_FreeValue(c, x);
    }
    JS_FreeValue(c, f); JS_FreeValue(c, arr);
    return String::createFromUtf8(rt, finish(b, v));
  });
  def("settle", 4, [](Runtime &rt, const Value &, const Value *a, size_t) -> Value {
    auto it = boxes.find((int)a[0].asNumber()); if (it == boxes.end()) return Value::undefined();
    Box *b = it->second.get(); JSContext *c = b->ctx; int cid = (int)a[1].asNumber(); bool ok = a[2].getBool(); std::string json = a[3].asString(rt).utf8(rt);
    auto p = b->pending.find(cid); if (p == b->pending.end()) return Value::undefined();
    JSValue arg = ok ? JS_ParseJSON(c, json.c_str(), json.size(), "host") : JS_NewError(c);
    if (!ok) JS_SetPropertyStr(c, arg, "message", JS_NewString(c, json.c_str()));
    Slice slice(b);
    JSValue r = JS_Call(c, ok ? p->second.first : p->second.second, JS_UNDEFINED, 1, &arg);
    JS_FreeValue(c, r); JS_FreeValue(c, arg); JS_FreeValue(c, p->second.first); JS_FreeValue(c, p->second.second); b->pending.erase(p);
    pump(b); return Value::undefined();
  });
  def("result", 2, [](Runtime &rt, const Value &, const Value *a, size_t) -> Value { // "" while still waiting
    auto it = boxes.find((int)a[0].asNumber()); if (it == boxes.end()) return String::createFromUtf8(rt, "");
    Box *b = it->second.get(); auto w = b->waiting.find((int)a[1].asNumber());
    if (w == b->waiting.end() || waits(b, w->second)) return String::createFromUtf8(rt, "");
    JSValue v = w->second; b->waiting.erase(w);
    return String::createFromUtf8(rt, settled(b, v));
  });
  def("dispose", 1, [](Runtime &rt, const Value &, const Value *a, size_t) -> Value {
    auto it = boxes.find((int)a[0].asNumber()); if (it == boxes.end()) return Value::undefined();
    Box *b = it->second.get(); for (auto &p : b->pending) { JS_FreeValue(b->ctx, p.second.first); JS_FreeValue(b->ctx, p.second.second); }
    for (auto &w : b->waiting) JS_FreeValue(b->ctx, w.second);
    JS_FreeContext(b->ctx); JS_FreeRuntime(b->rt); boxes.erase(it); return Value::undefined();
  });
  rt.global().setProperty(rt, "__utopiaSandbox", api);
}
}
