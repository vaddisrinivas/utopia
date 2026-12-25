// The part of JSI that modules/utopia-sandbox uses, as plain C++ values, so the binding builds and runs on a desktop (test/native-sandbox.test.ts).
#pragma once
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <vector>
namespace facebook::jsi {
struct Runtime; struct Value; struct Object; struct Function; struct Array; struct String;
using HostFunctionType = std::function<Value(Runtime &, const Value &, const Value *, size_t)>;
struct Data { double num = 0; bool flag = false; std::string text; std::map<std::string, Value> *props = nullptr; std::vector<Value> *items = nullptr; HostFunctionType fn; };
struct Value {
  std::shared_ptr<Data> d;
  Value() : d(std::make_shared<Data>()) {}
  Value(double n) : Value() { d->num = n; }
  Value(int n) : Value((double)n) {}
  Value(bool b) : Value() { d->flag = b; }
  static Value undefined() { return Value(); }
  double asNumber() const { return d->num; }
  bool getBool() const { return d->flag; }
  String asString(Runtime &) const;
  Object asObject(Runtime &) const;
};
struct String : Value { static String createFromUtf8(Runtime &, const std::string &s) { String v; v.d->text = s; return v; } std::string utf8(Runtime &) const { return d->text; } };
struct Object : Value {
  Object() {}
  explicit Object(Runtime &) {}
  void setProperty(Runtime &, const char *k, const Value &v) { if (!d->props) d->props = new std::map<std::string, Value>(); (*d->props)[k] = v; }
  Value getProperty(Runtime &, const char *k) const { return (*d->props)[k]; }
  Array asArray(Runtime &) const;
  Function asFunction(Runtime &) const;
};
struct Array : Object { size_t size(Runtime &) const { return d->items ? d->items->size() : 0; } Value getValueAtIndex(Runtime &, size_t i) const { return (*d->items)[i]; } };
struct PropNameID { static PropNameID forAscii(Runtime &, const char *) { return {}; } };
struct Function : Object {
  static Function createFromHostFunction(Runtime &, const PropNameID &, unsigned, HostFunctionType f) { Function v; v.d->fn = std::move(f); return v; }
  template <class... A> Value call(Runtime &rt, A &&...a) const { Value args[] = {Value(a)...}; return d->fn(rt, Value(), args, sizeof...(a)); }
};
struct Runtime { Object g; Object global() { return g; } };
inline String Value::asString(Runtime &) const { String v; v.d = d; return v; }
inline Object Value::asObject(Runtime &) const { Object v; v.d = d; return v; }
inline Array Object::asArray(Runtime &) const { Array v; v.d = d; return v; }
inline Function Object::asFunction(Runtime &) const { Function v; v.d = d; return v; }
}
