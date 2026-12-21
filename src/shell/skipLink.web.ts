import { theme } from "@utopia/theme/theme";
import { t } from "./strings";

/** Skip to content (WCAG 2.4.1): the first Tab stop, hidden until focused, moves focus into the `main` landmark. */
export function installSkipLink(): () => void {
  const a = document.createElement("a"), style = document.createElement("style");
  a.href = "#main";
  a.textContent = t("nav.skip");
  a.className = "utopia-skip";
  style.textContent = `.utopia-skip{position:fixed;left:8px;top:-100px;z-index:99999;display:flex;align-items:center;box-sizing:border-box;min-height:44px;padding:0 16px;border-radius:${theme.round.md}px;background:${theme.color.accent};color:${theme.color.accentText};font:600 15px system-ui,sans-serif;text-decoration:none}.utopia-skip:focus{top:8px}`;
  a.onclick = (e) => {
    const main = document.querySelector<HTMLElement>('[role="main"]');
    if (!main) return;
    e.preventDefault();
    main.tabIndex = -1;
    main.focus({ preventScroll: false });
  };
  document.head.append(style);
  document.body.prepend(a);
  return () => (a.remove(), style.remove());
}
