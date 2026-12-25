// The phones' sandbox binding on a desktop: each case runs code that would hang it, and prints how long it took and what came back.
#include "UtopiaSandbox.h"
#include <chrono>
#include <cstdio>
using namespace facebook::jsi;

int main() {
  Runtime rt; utopia::installSandbox(rt);
  Object api = rt.global().getProperty(rt, "__utopiaSandbox").asObject(rt);
  auto fn = [&](const char *n) { return api.getProperty(rt, n).asObject(rt).asFunction(rt); };
  std::vector<int> asked;
  Function host = Function::createFromHostFunction(rt, {}, 3, [&](Runtime &, const Value &, const Value *a, size_t) { asked.push_back((int)a[0].asNumber()); return Value(); });
  const std::string spin = "for (var t = Date.now(); Date.now() - t < 6000;) {}";
  const std::string chain = "var end = Date.now() + 6000; var f = () => { if (Date.now() < end) Promise.resolve().then(f, f) }; f();";
  const std::pair<const char *, std::string> cases[] = {
    {"toJSON of an answer", "({ toJSON() { " + spin + " } })"},
    {"toJSON of a thrown value", "throw { toJSON() { " + spin + " }, toString() { " + spin + " } }"},
    {"message of a rejection", "Promise.reject({ toString() { " + spin + " } })"},
    {"a job chain that restarts", chain + " new Promise(() => {})"},
    {"then on every object", "Object.defineProperty(Object.prototype, 'then', { get() { " + spin + " }, configurable: true }); host.get()"},
  };
  for (auto &c : cases) {
    Object limits; limits.setProperty(rt, "timeoutMs", 300); limits.setProperty(rt, "memoryBytes", 16 << 20); limits.setProperty(rt, "stackBytes", 512 << 10);
    Array names; names.d->items = new std::vector<Value>{String::createFromUtf8(rt, "get")};
    Value h = fn("create").call(rt, names, limits, host);
    asked.clear();
    auto start = std::chrono::steady_clock::now();
    std::string out = fn("eval").call(rt, h, String::createFromUtf8(rt, c.second)).asString(rt).utf8(rt);
    for (int cid : asked) { fn("settle").call(rt, h, cid, true, String::createFromUtf8(rt, "{\"a\":1}")); out = fn("result").call(rt, h, 1).asString(rt).utf8(rt); }
    long ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count();
    std::printf("%s\t%ld\t%s\n", c.first, ms, out.c_str());
    std::fflush(stdout);
    fn("dispose").call(rt, h); // as script.ts does: an engine assert here would take the app down
  }
}
