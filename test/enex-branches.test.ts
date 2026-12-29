// The Markdown an Evernote note body becomes today, every tag md() knows.
import { describe, expect, it } from "vitest";
import { parseEnex } from "@utopia/runtime/formats/enex";

const note = (enml: string, extra = "") => `<en-export><note><title>T</title><content><![CDATA[<?xml version="1.0" encoding="UTF-8"?><en-note>${enml}</en-note>]]></content>${extra}</note></en-export>`;
const md = (enml: string, extra = "") => (parseEnex(note(enml, extra))[0] as Record<string, unknown>).text;

const cases: [string, string, string][] = [
  ["text with runs of space", "a  \n  b", "a b"],
  ["a line break", "a<br/>b", "a\nb"],
  ["blocks start on their own line", "a<div>b</div><p>c</p><table>t</table>d", "a\nb\nc\nt\nd"],
  ["headings", "<h1>a</h1><h2>b</h2><h3>c</h3><h4>d</h4><h5>e</h5><h6>f</h6>", "# a\n## b\n### c\n#### d\n##### e\n###### f"],
  ["a quote", "<blockquote> q </blockquote>", "> q"],
  ["preformatted text keeps its spaces", "<pre>x  =  1\n  y</pre>", "```\nx  =  1\n  y\n```"],
  ["bold, italic, struck, code", "<b>a</b> <strong>b</strong> <i>c</i> <em>d</em> <s>e</s> <strike>f</strike> <del>g</del> <code>h</code>", "**a** **b** *c* *d* ~~e~~ ~~f~~ ~~g~~ `h`"],
  ["wrappers add nothing", "<u>a</u><span>b</span><font>c</font><center>d</center><table><thead><tr><th>H</th></tr></thead><tbody><tr><td>v</td></tr></tbody></table>", "abcd\n| H |\n| v |"],
  ["a rule", "a<hr/>b", "a\n---\nb"],
  ["links", '<a href="https://a.org">A</a> <a href="https://b.org"> </a> <a>plain</a>', "[A](https://a.org) [https://b.org](https://b.org) plain"],
  ["bullets and numbers", "<ul><li>a</li><li> b </li></ul><ol><li>c</li><li>d</li></ol>", "- a\n- b\n1. c\n2. d"],
  ["the spaces beside bold and linked words stay", '<b>Hello </b>world<b></b> see<a href="https://a.org"> this </a>now', "**Hello** world see [this](https://a.org) now"],
  ["a list in a list", "Buy<ul><li>Parent<ul><li>Child</li></ul></li><li><div>Next</div><div>more</div></li></ul>", "Buy\n- Parent\n  - Child\n- Next\n  more"],
  ["a list beside its item, as Evernote writes it", "<ol><li><div>One</div></li><ol><li><div>Sub</div></li></ol><li><div>Two</div></li></ol>", "1. One\n   1. Sub\n2. Two"],
  ["an Evernote 10 checklist keeps its ticks", '<ul style="--en-todo:true;"><li style="--en-checked:true;"><div>a</div></li><li style="--en-checked:false;"><div>b</div></li></ul>', "- [x] a\n- [ ] b"],
  ["cells keep pipes and lines inside", "<table><tr><td>a|b</td><td>c<br/>d</td></tr></table>", "| a\\|b | c d |"],
  ["checkboxes", '<en-todo checked="true"/>a<br/><en-todo checked="false"/>b<br/><en-todo/>c', "- [x] a\n- [ ] b\n- [ ] c"],
  ["encrypted text", "<en-crypt>zzz</en-crypt>", "[encrypted text]"],
  ["a tag nobody knows", "<blink>a</blink>", "a"],
];

describe("enex body", () => {
  it.each(cases)("%s", (_, enml, out) => expect(md(enml)).toBe(out));

  it("attachments are named where they sit, images as images", () => {
    const res = `<resource><data encoding="base64">aGk=</data><mime>image/png</mime><resource-attributes><file-name>p.png</file-name></resource-attributes></resource>`;
    expect(md('<en-media hash="49f68a5c8493ec2c0bf489821c21fc3b" type="image/png"/> <en-media hash="nah" type="text/plain"/>', res)).toBe("![p.png](p.png) [p.png](p.png)"); // an unknown hash takes the next attachment by place, then the last one
    expect(md('<en-media hash="nah" type="image/gif"/>')).toBe("![nah](nah)");
  });
});
