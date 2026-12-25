// Where a check()/lint() message points: the action, component, list or utopia key it names. Shared by the JSON and YAML language servers and the CLI (ADR 0077):
// each gives `at` (a node by key path) and `comp` (a component node by id); this works out which one a message names.
/** @public used by packages/tools, which knip skips in a tree without the tools overlay */
export function locate<T>(message: string, at: (...p: string[]) => T | undefined, comp: (id: string) => T | undefined): T | undefined {
  const m = (re: RegExp) => re.exec(message)?.[1];
  const action = m(/^(?:action|function|call) "?([\w-]+)/) ?? m(/^action ([\w-]+)/);
  if (action && at("utopia", "actions", action)) return at("utopia", "actions", action);
  const c = m(/component ([\w-]+)/) ?? m(/at ([\w-]+)$/) ?? m(/^(?:TextField|Button|Image) ([\w-]+)/);
  if (c && comp(c)) return comp(c);
  const list = m(/^(?:lists|model|types|accepts) ([\w-]+)/);
  if (list) return at("utopia", "data", "schema", "properties", list) ?? at("utopia", "data", "model", list) ?? at("utopia", "data", "types", list);
  const key = m(/^utopia: unknown key "([^"]+)"/);
  if (key) return at("utopia", key);
  const top = m(/^(computed|widget|schedule|migrations|strings|permissions|needs|wants|shares|sample|uses|hosts|connectors|dataVersion)\b/);
  return top ? at("utopia", top) ?? at("utopia", "data", top) ?? at("utopia", "triggers", top) ?? at("utopia", "permissions", top) : undefined;
}
