// @vitest-environment jsdom
// A web link in formatted text says where it goes when its words don't: somebody else's text can't pass one address off as another.
import { expect, it } from "vitest";
import MarkdownIt from "markdown-it";
import { sayWhere } from "@utopia/util/url";

const mdit = MarkdownIt({ linkify: true, typographer: true });
mdit.core.ruler.push("where", sayWhere as never);

const shown = (text: string) => mdit.parse(text, {}).flatMap((t) => t.children ?? []).map((t) => t.content).join("");

it.each([
  ["[https://bank.example](https://evil.example/x)", "https://bank.example (evil.example)"],
  ["[**your bank**](http://evil.example)", "your bank (evil.example)"],
  ["[bank.example](https://bank.example@evil.example)", "bank.example (evil.example)"],
  ["see https://www.bank.example/a now", "see https://www.bank.example/a now"],
  ["[bank.example](https://www.bank.example/login)", "bank.example"],
  ["[https://bank.example](https:///evil.example/x)", "https://bank.example (evil.example)"], // a browser goes there however many slashes stand before it
  ["[your bank](https:/evil.example)", "your bank (evil.example)"],
  ["[your bank](https:evil.example)", "your bank (evil.example)"],
  ["[write to us](mailto:a@bank.example)", "write to us"],
])("%s", (text, says) => expect(shown(text)).toBe(says));
