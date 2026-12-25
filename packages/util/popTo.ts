/** A navigator's state after an action, with "move an open screen back to the top" turned into "go back to it". Android's native stack draws screens over each other when one moves. */
export function backNotMove<S extends { index: number; routes: readonly { key: string }[] }>(before: S, after: S | null): S | null {
  const top = after?.routes[after.routes.length - 1];
  if (!after || !top || after.routes.length !== before.routes.length) return after;
  const at = before.routes.findIndex((r) => r.key === top.key);
  return at < 0 || at === before.routes.length - 1 ? after : { ...after, index: at, routes: [...before.routes.slice(0, at), top] };
}

/** The same for what a router's action returns: `{ state, … }`, or null or "not mine", passed through. */
export function resultBackNotMove<S extends { index: number; routes: readonly { key: string }[] }, R>(before: S, result: R): R {
  if (!result || typeof result !== "object" || !("state" in result)) return result;
  return { ...result, state: backNotMove(before, result.state as S) };
}
