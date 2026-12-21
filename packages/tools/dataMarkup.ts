// YAML, TOML, XML, HTML and property-list tools.
import { UserError } from "@utopia/util/say";
import { tool, unhex, utf8, type Bytes, type Field, type Inputs, type Out, type Tool } from "./kit";
import { isObj, parseJson, unifiedDiff, type Json } from "./dataLib";
import { formatToml, parseToml, toToml } from "./dataToml";
import { elements, formatHtml, formatXml, jsonToXml, minifyXml, parseHtml, parsePlist, parseXml, resolveUrl, rootOf, select, serialize, xmlToJson, type XEl } from "./dataXml";
import { evalXpath } from "./dataXpath";
import { validateXsd } from "./dataXsd";
import { formatYaml, lintYaml, parseYamlAll, toYaml } from "./dataYaml";

const long = (name: string, label: string, value?: string): Field => ({ name, label, kind: "long", ...(value !== undefined && { value }) });
const T = (id: string, name: string, summary: string, inputs: Field[], run: (i: Inputs) => Out, tests: [Inputs, Out | ((o: Out) => boolean)][]): Tool => tool({ id, name, summary, group: "data", in: inputs, run, tests });
const yamlValue = (s: string): Json => { const d = parseYamlAll(s); return d.length > 1 ? d : d[0] ?? null; };
const INDENTS: Record<string, string> = { "2 spaces": "  ", "4 spaces": "    ", tab: "\t" };

/** Parse text in a named (or guessed) format. */
function load(text: string, from: string): Json {
  const s = String(text ?? "").trim();
  const f = from === "auto" || !from ? (s.startsWith("<") ? "xml" : /^[{[]/.test(s) ? "json" : /^\s*\[[^\]]+\]\s*$/m.test(s) || /^[\w."-]+\s*=\s*\S/m.test(s) ? "toml" : "yaml") : from;
  return f === "json" ? parseJson(s) : f === "toml" ? parseToml(s) : f === "xml" ? xmlToJson(parseXml(s)) : yamlValue(s);
}

/** .a.b[0]["x y"] style paths. */
function getPath(v: Json, path: string): Json {
  const p = path.trim();
  if (p === "" || p === ".") return v;
  const toks = [...p.matchAll(/\.?([^.[\]"']+)|\[(-?\d+)\]|\[\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*\]/g)];
  if (toks.map((m) => m[0]).join("") !== p.replace(/^(?=[^.[])/, ".") && toks.map((m) => m[0]).join("") !== p) throw new UserError("{m}", { m: `Can't read path "${p}" (use .key, [0] or ["key"])` });
  let cur: Json | undefined = v;
  for (const m of toks) {
    if (m[2] !== undefined) { if (!Array.isArray(cur)) throw new UserError("[{a0}] needs an array", { a0: m[2] }); const ix: number = +m[2] < 0 ? cur.length + +m[2] : +m[2]; cur = cur[ix]; }
    else { const k = m[1] ?? m[3]?.replace(/\\(.)/g, "$1") ?? m[4]; cur = isObj(cur) ? cur[k] : Array.isArray(cur) && /^\d+$/.test(k) ? cur[+k] : undefined; }
    if (cur === undefined) throw new UserError("Nothing at {a0}", { a0: m[0] });
  }
  return cur;
}

const propKey = (k: string) => k.replace(/[\\ :=#!]/g, (c) => `\\${c}`);
const propVal = (v: string) => v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t").replace(/^ /, "\\ ");
function properties(v: Json): string {
  const out: string[] = [];
  const walk = (x: Json, key: string) => {
    if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${key}[${i}]`));
    else if (isObj(x)) for (const [k, y] of Object.entries(x)) walk(y, key ? `${key}.${k}` : k);
    else out.push(`${propKey(key)} = ${propVal(x === null ? "" : String(x))}`);
  };
  walk(v, "");
  return out.join("\n");
}

const htmlText = (e: XEl) => { const t = (n: XEl): string => n.kids.map((k) => (k.type === "text" ? k.value : k.type === "el" && !["script", "style", "template"].includes(k.name) ? (k.name === "br" ? "\n" : t(k)) : "")).join(""); return t(e).replace(/[ \t\r\n\f]+/g, " ").trim(); };

const PLIST_HEX = "62706c6973743030d601020304050607080b0c0d0e5164546c697374516e546e616d65526f6b527069420102a2090a516113fffffffffffffffd102a5655746f70696109233ff80000000000000815171c1e2326292c2f313a3c43440000000000000101000000000000000f0000000000000000000000000000004d";
const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="order"><xs:complexType><xs:sequence>
    <xs:element name="item" maxOccurs="unbounded"><xs:complexType><xs:sequence>
      <xs:element name="sku"><xs:simpleType><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{3}-\\d+"/></xs:restriction></xs:simpleType></xs:element>
      <xs:element name="qty" type="xs:positiveInteger"/>
    </xs:sequence><xs:attribute name="gift" type="xs:boolean"/></xs:complexType></xs:element>
  </xs:sequence><xs:attribute name="id" type="xs:int" use="required"/></xs:complexType></xs:element>
</xs:schema>`;

export const tools: Tool[] = [
  T("data.get-path", "Get Value by Path", "Read one value from YAML, JSON, TOML or XML with a simple path such as .owner.login or .items[0].", [long("text", "Document"), { name: "path", value: ".", hint: ".owner.login or .items[0]" }, { name: "from", label: "Format", kind: "choice", options: ["auto", "yaml", "json", "toml", "xml"], value: "auto" }],
    (i) => { const v = getPath(load(i.text, i.from), String(i.path ?? ".")); return (v === null ? "null" : v) as Out; }, [
      [{ text: "owner:\n  login: octo\nitems: [a, b]", path: ".owner.login" }, "octo"],
      [{ text: '{"items":[{"id":1},{"id":2}]}', path: ".items[-1]" }, { id: 2 }],
      [{ text: '[server]\nports = [80, 443]', path: "server.ports[1]", from: "toml" }, 443],
      [{ text: '<cfg><db host="h"><port>5432</port></db></cfg>', path: '.cfg.db["@host"]' }, "h"],
    ]),
  T("data.html-format", "Format / Tidy HTML", "Indent HTML and repair it: implied end tags, quoted attributes, unclosed elements closed.", [long("html", "HTML")], (i) => formatHtml(parseHtml(i.html)), [
    [{ html: "<div class=a><p>One<p>Two <b>bold</b><ul><li>x<li>y</ul></div><img src=a.png>" }, '<div class="a">\n  <p>One</p>\n  <p>Two <b>bold</b></p>\n  <ul>\n    <li>x</li>\n    <li>y</li>\n  </ul>\n</div>\n<img src="a.png">\n'],
    [{ html: "<pre>  keep\n   this</pre><script>if (a<b) x()</script>" }, "<pre>  keep\n   this</pre>\n<script>if (a<b) x()</script>\n"],
  ]),
  T("data.html-links", "List Links in HTML", "Every link (href) in a saved web page, optionally made absolute.", [long("html", "HTML"), { name: "base", label: "Page address", hint: "optional, to resolve relative links" }, { name: "unique", label: "Remove duplicates", kind: "bool", value: true }], (i) => {
    const links = elements(parseHtml(i.html)).filter((e) => e.attrs.href !== undefined && e.name !== "base").map((e) => resolveUrl(e.attrs.href.trim(), String(i.base ?? "").trim()));
    return (i.unique === false ? links : [...new Set(links)]).join("\n");
  }, [
    [{ html: '<a href="/a">A</a><link rel=stylesheet href="s.css"><a href="https://x.org/">X</a><a href="/a">again</a><a name=n>no</a>', base: "https://site.com/dir/page.html" }, "https://site.com/a\nhttps://site.com/dir/s.css\nhttps://x.org/"],
    [{ html: "<a href=../up>u</a><a href=../up>u</a>", unique: false }, "../up\n../up"],
  ]),
  T("data.html-select", "Select HTML Elements (CSS)", "The HTML of every element matching a CSS selector.", [long("html", "HTML"), { name: "selector", hint: "e.g. table.prices tr" }], (i) => select(parseHtml(i.html), String(i.selector ?? "")).map((e) => serialize(e, true)).join("\n"), [
    [{ html: '<table class=prices><tr><td>a</td><td>1</td><tr><td>b</td><td>2</td></table><p class="x y">p</p>', selector: "table.prices tr td:last-child, p.y" }, '<td>1</td>\n<td>2</td>\n<p class="x y">p</p>'],
    [{ html: "<ul><li>1</li><li id=two>2</li><li>3</li></ul>", selector: "#two ~ li" }, "<li>3</li>"],
  ]),
  T("data.html-select-attr", "Attribute of HTML Elements (CSS)", "An attribute (href, src, …) of each element matching a CSS selector.", [long("html", "HTML"), { name: "selector", hint: "e.g. img" }, { name: "attribute", value: "href" }], (i) => select(parseHtml(i.html), String(i.selector ?? "")).map((e) => e.attrs[String(i.attribute ?? "").toLowerCase()]).filter((v) => v !== undefined).join("\n"), [
    [{ html: '<img src="a.png" alt="A"><img alt="no src"><img src=b.jpg>', selector: "img", attribute: "src" }, "a.png\nb.jpg"],
    [{ html: '<a href="x" data-id=7>x</a>', selector: "a[data-id]", attribute: "DATA-ID" }, "7"],
  ]),
  T("data.html-select-text", "Text of HTML Elements (CSS)", "The text of each element matching a CSS selector (scripts and styles skipped).", [long("html", "HTML"), { name: "selector", hint: "e.g. h2" }], (i) => select(parseHtml(i.html), String(i.selector ?? "")).map(htmlText).join("\n"), [
    [{ html: "<h2>One <em>fish</em></h2><div><h2>  Two\n fish </h2><script>x</script></div>", selector: "h2" }, "One fish\nTwo fish"],
    [{ html: "<p>a &amp; b<script>var x</script></p>", selector: "p" }, "a & b"],
  ]),
  T("data.json-to-toml", "JSON to TOML", "Convert JSON to TOML (objects become [tables], arrays of objects [[tables]]).", [long("json", "JSON")], (i) => toToml(parseJson(i.json)), [
    [{ json: '{"title":"x","owner":{"name":"Tom","tags":["a"]},"servers":[{"ip":"10.0.0.1"},{"ip":"10.0.0.2"}],"a b":1.5}' }, 'title = "x"\n"a b" = 1.5\n\n[owner]\nname = "Tom"\ntags = [ "a" ]\n\n[[servers]]\nip = "10.0.0.1"\n\n[[servers]]\nip = "10.0.0.2"\n'],
    [{ json: '{"a":{"b":{"c":1}},"m":[[1,2],["x"]],"e":[],"t":"1979-05-27","inl":[{"x":1},2]}' }, 'm = [ [ 1, 2 ], [ "x" ] ]\ne = []\nt = 1979-05-27\ninl = [ { x = 1 }, 2 ]\n\n[a.b]\nc = 1\n'],
  ]),
  T("data.json-to-xml", "JSON to XML", 'Convert JSON to XML ("@name" keys become attributes, "#text" becomes text).', [long("json", "JSON"), { name: "root", label: "Root element", hint: "blank = from a single top-level key, else <root>" }], (i) => jsonToXml(parseJson(i.json), String(i.root ?? "")), [
    [{ json: '{"book":{"@id":"1","title":"A & B","tag":["x","y"],"price":{"@cur":"EUR","#text":"9"}}}' }, '<?xml version="1.0" encoding="UTF-8"?>\n<book id="1">\n  <title>A &amp; B</title>\n  <tag>x</tag>\n  <tag>y</tag>\n  <price cur="EUR">9</price>\n</book>\n'],
    [{ json: "[1,2]" }, '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n  <item>1</item>\n  <item>2</item>\n</root>\n'],
  ]),
  T("data.json-to-yaml", "JSON to YAML", "Convert JSON to block-style YAML.", [long("json", "JSON"), { name: "indent", kind: "number", value: 2 }], (i) => toYaml(parseJson(i.json), Math.max(1, Number(i.indent) || 2)), [
    [{ json: '{"a":[1,{"b":"yes","c":"multi\\nline\\n"}],"d":null,"e":""}' }, 'a:\n  - 1\n  - b: "yes"\n    c: |\n      multi\n      line\nd: null\ne: ""\n'],
    [{ json: '{"list":[[1,2],[]],"o":{},"s":["- a","#b","1.0","null","on"," pad"]}' }, 'list:\n  - - 1\n    - 2\n  - []\no: {}\ns:\n  - "- a"\n  - "#b"\n  - "1.0"\n  - "null"\n  - "on"\n  - " pad"\n'],
    [{ json: '"just: text"' }, '"just: text"\n'],
  ]),
  tool({
    id: "data.plist-to-json", name: "Plist to JSON", summary: "An Apple property list (XML, binary or old-style text) as JSON; data is base64.", group: "data",
    in: [{ name: "file", label: "Property list", kind: "file", accept: ".plist,application/x-plist,application/xml,text/xml" }],
    run: (i) => parsePlist((i.file as Bytes).data) as Out,
    tests: [
      [{ file: { name: "a.plist", mime: "", data: unhex(PLIST_HEX) } }, { d: "AQI=", list: ["a", -3], n: 42, name: "Utopia", ok: true, pi: 1.5 }],
      [{ file: { name: "b.plist", mime: "", data: utf8('<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleName</key><string>App</string><key>Ver</key><integer>3</integer><key>Flags</key><array><true/><false/><real>2.5</real></array></dict></plist>') } }, { CFBundleName: "App", Ver: 3, Flags: [true, false, 2.5] }],
      [{ file: { name: "c.strings", mime: "", data: utf8('{ name = "My App"; list = (a, "b c"); }') } }, { name: "My App", list: ["a", "b c"] }],
    ],
  }),
  T("data.toml-format-diff", "TOML Format Diff", "Show how a TOML file would be tidied, as a unified diff (your text is left alone).", [long("toml", "TOML")], (i) => unifiedDiff(String(i.toml ?? "").replace(/\r\n/g, "\n"), formatToml(i.toml), "original", "formatted") || "Already formatted.", [
    [{ toml: "a=1\n[ t ]\nb  =  2\n" }, "--- original\n+++ formatted\n@@ -1,3 +1,4 @@\n-a=1\n-[ t ]\n-b  =  2\n+a = 1\n+\n+[t]\n+b = 2"],
    [{ toml: "a = 1\n" }, "Already formatted."],
  ]),
  T("data.toml-to-json", "TOML to JSON", "Convert TOML to JSON (dates stay as ISO text).", [long("toml", "TOML")], (i) => parseToml(i.toml), [
    [{ toml: 'title = "x"\n[owner]\nname = "Tom"\ndob = 1979-05-27T07:32:00Z\n[[p]]\nn = 1\n[[p]]\nn = 0x10' }, { title: "x", owner: { name: "Tom", dob: "1979-05-27T07:32:00Z" }, p: [{ n: 1 }, { n: 16 }] }],
    [{ toml: 'point = { x = 1, y = -2.5e3 }\ns = """\nline1\nline2"""\nlit = \'C:\\path\'\n"quoted key".a = true\nt = 07:32:00' }, { point: { x: 1, y: -2500 }, s: "line1\nline2", lit: "C:\\path", "quoted key": { a: true }, t: "07:32:00" }],
  ]),
  T("data.toml-to-yaml", "TOML to YAML", "Convert TOML to YAML.", [long("toml", "TOML")], (i) => toYaml(parseToml(i.toml)), [[{ toml: "a = [1, 2]\n[b]\nc = 'd'" }, "a:\n  - 1\n  - 2\nb:\n  c: d\n"], [{ toml: '[[fruit]]\nname = "apple"\n[[fruit.variety]]\nname = "red"\n[[fruit]]\nname = "banana"' }, "fruit:\n  - name: apple\n    variety:\n      - name: red\n  - name: banana\n"]]),
  T("data.toml-validate", "Validate TOML", "Parse TOML and report the first syntax error with its line and column.", [long("toml", "TOML")], (i) => { try { const v = parseToml(i.toml); return `Valid TOML: ${Object.keys(v).length} top-level key${Object.keys(v).length === 1 ? "" : "s"}`; } catch (e) { return (e as Error).message; } }, [
    [{ toml: "a = 1\n[b]\nc = 2" }, "Valid TOML: 2 top-level keys"],
    [{ toml: "a = 1\na = 2" }, 'TOML error at line 2, column 1: trying to redefine an already defined table or value'],
  ]),
  T("data.xml-format", "Format XML", "Pretty-print XML; elements with text stay on one line.", [long("xml", "XML"), { name: "indent", kind: "choice", options: Object.keys(INDENTS), value: "2 spaces" }], (i) => formatXml(parseXml(i.xml), INDENTS[i.indent] ?? "  ", /^\s*<\?xml/.test(i.xml)), [
    [{ xml: '<?xml version="1.0"?><a><b x="1">t</b><c/><!--n--></a>' }, '<?xml version="1.0" encoding="UTF-8"?>\n<a>\n  <b x="1">t</b>\n  <c/>\n  <!--n-->\n</a>\n'],
    [{ xml: "<a><b><c>1</c></b></a>", indent: "tab" }, "<a>\n\t<b>\n\t\t<c>1</c>\n\t</b>\n</a>\n"],
  ]),
  T("data.xml-minify", "Minify XML", "Remove whitespace between tags (and optionally comments).", [long("xml", "XML"), { name: "comments", label: "Remove comments", kind: "bool" }], (i) => minifyXml(parseXml(i.xml), !!i.comments), [
    [{ xml: '<a>\n  <b> keep me </b>\n  <!-- c -->\n  <pre xml:space="preserve">  x  </pre>\n</a>' }, '<a><b> keep me </b><!-- c --><pre xml:space="preserve">  x  </pre></a>'],
    [{ xml: "<a> <!-- c --> <b/> </a>", comments: true }, "<a><b/></a>"],
  ]),
  T("data.xml-to-json", "XML to JSON", 'Convert XML to JSON: attributes as "@name", text as "#text", repeated elements as arrays.', [long("xml", "XML"), { name: "prefix", label: "Attribute prefix", value: "@" }], (i) => xmlToJson(parseXml(i.xml), String(i.prefix ?? "@")) as Out, [
    [{ xml: '<book id="1"><title>A</title><tag>x</tag><tag>y</tag><price cur="EUR">9</price><empty/></book>' }, { book: { "@id": "1", title: "A", tag: ["x", "y"], price: { "@cur": "EUR", "#text": "9" }, empty: "" } }],
    [{ xml: '<a b="1"/>', prefix: "+@" }, { a: { "+@b": "1" } }],
  ]),
  T("data.xml-validate", "Validate XML", "Check that XML is well-formed; errors give the line and column.", [long("xml", "XML")], (i) => { try { const d = parseXml(i.xml); return `Well-formed XML: root <${rootOf(d)!.name}>, ${elements(d).length} element${elements(d).length === 1 ? "" : "s"}`; } catch (e) { return (e as Error).message; } }, [
    [{ xml: "<a><b/><c>t</c></a>" }, "Well-formed XML: root <a>, 3 elements"],
    [{ xml: "<a>\n  <b></a>" }, "XML error at line 2, column 6: end tag </a> doesn't match <b>"],
  ]),
  T("data.xml-xsd-validate", "Validate XML against XSD", "Check an XML document against an XML Schema: structure, required items, types, patterns, enumerations.", [long("xml", "XML"), long("schema", "XSD schema", XSD)], (i) => { const errs = validateXsd(i.xml, i.schema); return errs.length ? errs.join("\n") : "Valid: the document matches the schema."; }, [
    [{ xml: '<order id="7"><item gift="true"><sku>ABC-1</sku><qty>2</qty></item></order>', schema: XSD }, "Valid: the document matches the schema."],
    [{ xml: '<order><item><sku>abc</sku><qty>0</qty><note/></item></order>', schema: XSD }, '/order: missing required attribute "id"\n/order/item: unexpected element <note>\n/order/item/sku: "abc" doesn\'t match the pattern [A-Z]{3}-\\d+\n/order/item/qty: "0" is not a valid positiveInteger'],
  ]),
  T("data.xpath", "XPath Query", "Evaluate an XPath 1.0 expression on XML (node-sets one per line).", [long("xml", "XML"), { name: "expr", label: "XPath", hint: "e.g. //item/@id" }], (i) => evalXpath(parseXml(i.xml), String(i.expr ?? "")), [
    [{ xml: '<r><item id="a" p="3"/><item id="b" p="12"/><item id="c" p="7"/></r>', expr: "//item[@p > 5]/@id" }, "b\nc"],
    [{ xml: "<r><n>2</n><n>3.5</n></r>", expr: "sum(//n) * 2" }, "11"],
    [{ xml: "<r><a>x</a></r>", expr: "/r/a" }, "<a>x</a>"],
  ]),
  T("data.yaml-format", "Format YAML", "Re-indent YAML consistently; comments and block text are kept.", [long("yaml", "YAML"), { name: "indent", kind: "number", value: 2 }], (i) => formatYaml(i.yaml, Math.max(1, Number(i.indent) || 2)), [
    [{ yaml: "# conf\nserver:\n    host: x   # main\n    ports:\n        - 80\n        - name: tls\n          port: 443\n    motd: |\n        hi\n          there\nkey:    v\n" }, "# conf\nserver:\n  host: x # main\n  ports:\n    - 80\n    - name: tls\n      port: 443\n  motd: |\n    hi\n      there\nkey: v\n"],
    [{ yaml: "a:\n  b: 1", indent: 4 }, "a:\n    b: 1\n"],
  ]),
  T("data.yaml-lint", "Lint YAML", "Find syntax errors, duplicate keys, bad indentation and style problems in YAML.", [long("yaml", "YAML"), { name: "rules", kind: "choice", options: ["default", "relaxed"], value: "default" }], (i) => lintYaml(i.yaml, i.rules === "relaxed"), [
    [{ yaml: "---\na: 1\nb:  yes\na: 2 \n" }, '3:4  error  too many spaces after colon  (colons)\n3:5  warning  truthy value should be one of [false, true]  (truthy)\n4:1  error  duplication of key "a" in mapping  (key-duplicates)\n4:5  error  trailing spaces  (trailing-spaces)'],
    [{ yaml: "---\nlist:\n  - a\n  - b\n" }, "No problems found."],
    [{ yaml: "a: [1, 2", rules: "relaxed" }, (o) => String(o).startsWith("1:") && String(o).includes("syntax error") && String(o).includes("new-line-at-end-of-file")],
  ]),
  T("data.yaml-to-json", "YAML to JSON", "Convert YAML (anchors, merge keys, multi-document streams) to JSON.", [long("yaml", "YAML")], (i) => yamlValue(i.yaml) as Out, [
    [{ yaml: "base: &b {x: 1}\nderived:\n  <<: *b\n  y: [a, 'b']\nn: ~\ntext: >\n  folded\n  line\n" }, { base: { x: 1 }, derived: { x: 1, y: ["a", "b"] }, n: null, text: "folded line\n" }],
    [{ yaml: "--- 1\n--- two\n" }, [1, "two"]],
  ]),
  T("data.yaml-to-properties", "YAML to .properties", "Flatten YAML or JSON into Java-style key = value lines.", [long("yaml", "YAML or JSON"), { name: "from", kind: "choice", options: ["yaml", "json"], value: "yaml" }], (i) => properties(i.from === "json" ? parseJson(i.yaml) : yamlValue(i.yaml)), [
    [{ yaml: "server:\n  port: 8080\n  hosts: [a, b]\nmsg: \"line1\\nline2\"\nkey with space: x\n" }, "server.port = 8080\nserver.hosts[0] = a\nserver.hosts[1] = b\nmsg = line1\\nline2\nkey\\ with\\ space = x"],
    [{ yaml: '{"a":{"b":null}}', from: "json" }, "a.b = "],
  ]),
  T("data.yaml-to-toml", "YAML to TOML", "Convert YAML to TOML.", [long("yaml", "YAML")], (i) => toToml(yamlValue(i.yaml)), [[{ yaml: "name: x\ndb:\n  port: 5432\n" }, 'name = "x"\n\n[db]\nport = 5432\n'], [{ yaml: "a: 1\nlist:\n  - {x: 1}\n  - {x: 2}\nnested: {deep: {k: v}}\n" }, 'a = 1\n\n[[list]]\nx = 1\n\n[[list]]\nx = 2\n\n[nested.deep]\nk = "v"\n']]),
];
