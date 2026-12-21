// IME composition (Telugu, Hindi, Japanese, Chinese, Korean): while a candidate is being composed, Enter/Escape belong to the IME and every change is provisional.
/** True while an IME is composing: a DOM or RN-web event with `isComposing`, or the legacy keyCode 229 some browsers send instead. */
export const composing = (e: unknown): boolean => {
  const x = e as { isComposing?: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean; keyCode?: number } } | null | undefined;
  return !!(x?.isComposing || x?.keyCode === 229 || x?.nativeEvent?.isComposing || x?.nativeEvent?.keyCode === 229);
};

/**
 * Runs the action after each change, but while composing only once the composition has been quiet for `settle` ms (browsers don't hand RN a compositionend):
 * the text still updates at once, an action that reacts to it (search, filter, save) waits for the finished word. `flush` runs a pending one now (blur).
 */
export const composeGate = (settle = 350) => {
  let t: ReturnType<typeof setTimeout> | undefined, last: () => void = () => {};
  const clear = () => { if (t !== undefined) clearTimeout(t); t = undefined; };
  return {
    change(isComposing: boolean, run: () => void) { clear(); last = run; if (isComposing) t = setTimeout(() => { t = undefined; run(); }, settle); else run(); },
    flush() { if (t !== undefined) { clear(); last(); } },
    cancel: clear,
  };
};
