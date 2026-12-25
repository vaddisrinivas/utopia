/** Words squeezed until they stand letter by letter: a word of three letters or more on three lines or more, or with one letter a line. Runs inside the page (page.evaluate), so it uses nothing from outside itself. */
export function squeezed(left = 0): string[] {
  const out: string[] = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n = walk.nextNode(); n && out.length < 4; n = walk.nextNode()) {
    const el = n.parentElement!, s = getComputedStyle(el);
    if (el.closest("svg,canvas,select,script,style,textarea") || s.visibility === "hidden" || s.display === "none" || s.writingMode.startsWith("vertical")) continue;
    for (const m of n.textContent!.matchAll(/\p{L}{3,}/gu)) {
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const boxes = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0), lines = new Set(boxes.map((r) => Math.round(r.top))).size;
      if (lines < 2 || (lines < 3 && lines < m[0].length) || boxes[0].right <= left || boxes[0].bottom <= 0 || boxes[0].top >= innerHeight) continue;
      out.push(`R4 "${m[0]}" stands on ${lines} lines @${Math.round(boxes[0].left)},${Math.round(boxes[0].top)}`);
      break;
    }
  }
  return out;
}
