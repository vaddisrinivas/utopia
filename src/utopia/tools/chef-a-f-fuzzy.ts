// Fuzzy hashing (ssdeep / spamsum CTPH + compare) and BIP39 mnemonics. Our own code, ported from the published algorithms.
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { hex, lines, tool, unb64, unhex, utf8, type Inputs, type Tool } from "./kit";

// ---- CTPH (ssdeep 2.10+ single-pass engine: one piece hash per block size 3·2^i, picked at the end) ----
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const INIT = 0x28021967, PRIME = 0x01000193, WIN = 7, MIN_BS = 3, LEN = 64, NBH = 31;
const bs = (i: number) => MIN_BS * 2 ** i;
const sum = (h: number, c: number) => (Math.imul(h, PRIME) ^ c) >>> 0;
type BH = { h: number; half: number; dig: string; last: string; halfLast: string };

export function ctph(data: Uint8Array): string {
  let h1 = 0, h2 = 0, h3 = 0, n = 0;
  const win = new Uint8Array(WIN), bh: BH[] = [{ h: INIT, half: INIT, dig: "", last: "", halfLast: "" }];
  for (const c of data) {
    h2 = (h2 - h1 + WIN * c) >>> 0;
    h1 = (h1 + c - win[n % WIN]) >>> 0;
    win[n++ % WIN] = c;
    h3 = ((h3 << 5) ^ c) >>> 0;
    const r = (h1 + h2 + h3) >>> 0;
    for (const b of bh) (b.h = sum(b.h, c)), (b.half = sum(b.half, c));
    for (let i = 0; i < bh.length && r % bs(i) === bs(i) - 1; i++) {
      const b = bh[i];
      if (!b.dig && bh.length < NBH) bh.push({ ...bh[bh.length - 1], dig: "", last: "", halfLast: "" }); // first piece at this size: open the next size
      const ch = B64[b.h & 63];
      b.halfLast = B64[b.half & 63];
      if (b.dig.length < LEN - 1) {
        b.dig += ch;
        b.h = INIT;
        if (b.dig.length < LEN / 2) (b.half = INIT), (b.halfLast = "");
      } else b.last = ch; // slot 64 keeps being overwritten
    }
  }
  const r = (h1 + h2 + h3) >>> 0;
  let bi = 0;
  while (bs(bi) * LEN < data.length) bi++;
  bi = Math.min(bi, bh.length - 1);
  while (bi > 0 && bh[bi].dig.length < LEN / 2) bi--;
  const b = bh[bi], nx = bh[bi + 1];
  const s1 = b.dig + (r ? B64[b.h & 63] : b.last);
  const s2 = nx ? nx.dig.slice(0, LEN / 2 - 1) + (r ? B64[nx.half & 63] : nx.halfLast) : r ? B64[b.h & 63] : "";
  return `${bs(bi)}:${s1}:${s2}`;
}

// ---- compare (ssdeep fuzzy_compare) ----
const elim = (s: string) => s.replace(/(.)\1{3,}/g, "$1$1$1"); // runs longer than 3 → 3
const parse = (s: string) => {
  const m = /^\s*(\d+):([A-Za-z0-9+/]*):([A-Za-z0-9+/]*)/.exec(s);
  if (!m || m[2].length > LEN || m[3].length > LEN) throw new Error(`Not an ssdeep hash: ${s.trim().slice(0, 80)}`);
  return { bs: Number(m[1]), a: elim(m[2]), b: elim(m[3]) };
};
const common = (a: string, b: string) => { for (let i = 0; i + WIN <= a.length; i++) if (b.includes(a.slice(i, i + WIN))) return true; return false; };
const dist = (a: string, b: string) => { // insert 1, delete 1, replace 2
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (a[i] === b[j] ? 0 : 2)));
    row = next;
  }
  return row[b.length];
};
const score = (a: string, b: string, size: number) => {
  if (!common(a, b)) return 0;
  const s = 100 - Math.floor((100 * Math.floor((dist(a, b) * LEN) / (a.length + b.length))) / LEN);
  return size >= Math.floor((99 + WIN) / WIN) * MIN_BS ? s : Math.min(s, Math.floor(size / MIN_BS) * Math.min(a.length, b.length));
};
export function compare(x: string, y: string): number {
  const p = parse(x), q = parse(y);
  if (p.bs === q.bs) return p.a === q.a && p.b === q.b ? 100 : Math.max(score(p.a, q.a, p.bs), score(p.b, q.b, p.bs * 2));
  if (p.bs * 2 === q.bs) return score(q.a, p.b, q.bs);
  if (q.bs * 2 === p.bs) return score(p.a, q.b, p.bs);
  return 0;
}

// ---- BIP39 ----
// Official english.txt (sha256 of words joined by "\n" + "\n" = 2f5eed53…dbda).
const WORDS = "abandon ability able about above absent absorb abstract absurd abuse access accident account accuse achieve acid acoustic acquire across act action actor actress actual adapt add addict address adjust admit adult advance advice aerobic affair afford afraid again age agent agree ahead aim air airport aisle alarm album alcohol alert alien all alley allow almost alone alpha already also alter always amateur amazing among amount amused analyst anchor ancient anger angle angry animal ankle announce annual another answer antenna antique anxiety any apart apology appear apple approve april arch arctic area arena argue arm armed armor army around arrange arrest arrive arrow art artefact artist artwork ask aspect assault asset assist assume asthma athlete atom attack attend attitude attract auction audit august aunt author auto autumn average avocado avoid awake aware away awesome awful awkward axis baby bachelor bacon badge bag balance balcony ball bamboo banana banner bar barely bargain barrel base basic basket battle beach bean beauty because become beef before begin behave behind believe below belt bench benefit best betray better between beyond bicycle bid bike bind biology bird birth bitter black blade blame blanket blast bleak bless blind blood blossom blouse blue blur blush board boat body boil bomb bone bonus book boost border boring borrow boss bottom bounce box boy bracket brain brand brass brave bread breeze brick bridge brief bright bring brisk broccoli broken bronze broom brother brown brush bubble buddy budget buffalo build bulb bulk bullet bundle bunker burden burger burst bus business busy butter buyer buzz cabbage cabin cable cactus cage cake call calm camera camp can canal cancel candy cannon canoe canvas canyon capable capital captain car carbon card cargo carpet carry cart case cash casino castle casual cat catalog catch category cattle caught cause caution cave ceiling celery cement census century cereal certain chair chalk champion change chaos chapter charge chase chat cheap check cheese chef cherry chest chicken chief child chimney choice choose chronic chuckle chunk churn cigar cinnamon circle citizen city civil claim clap clarify claw clay clean clerk clever click client cliff climb clinic clip clock clog close cloth cloud clown club clump cluster clutch coach coast coconut code coffee coil coin collect color column combine come comfort comic common company concert conduct confirm congress connect consider control convince cook cool copper copy coral core corn correct cost cotton couch country couple course cousin cover coyote crack cradle craft cram crane crash crater crawl crazy cream credit creek crew cricket crime crisp critic crop cross crouch crowd crucial cruel cruise crumble crunch crush cry crystal cube culture cup cupboard curious current curtain curve cushion custom cute cycle dad damage damp dance danger daring dash daughter dawn day deal debate debris decade december decide decline decorate decrease deer defense define defy degree delay deliver demand demise denial dentist deny depart depend deposit depth deputy derive describe desert design desk despair destroy detail detect develop device devote diagram dial diamond diary dice diesel diet differ digital dignity dilemma dinner dinosaur direct dirt disagree discover disease dish dismiss disorder display distance divert divide divorce dizzy doctor document dog doll dolphin domain donate donkey donor door dose double dove draft dragon drama drastic draw dream dress drift drill drink drip drive drop drum dry duck dumb dune during dust dutch duty dwarf dynamic eager eagle early earn earth easily east easy echo ecology economy edge edit educate effort egg eight either elbow elder electric elegant element elephant elevator elite else embark embody embrace emerge emotion employ empower empty enable enact end endless endorse enemy energy enforce engage engine enhance enjoy enlist enough enrich enroll ensure enter entire entry envelope episode equal equip era erase erode erosion error erupt escape essay essence estate eternal ethics evidence evil evoke evolve exact example excess exchange excite exclude excuse execute exercise exhaust exhibit exile exist exit exotic expand expect expire explain expose express extend extra eye eyebrow fabric face faculty fade faint faith fall false fame family famous fan fancy fantasy farm fashion fat fatal father fatigue fault favorite feature february federal fee feed feel female fence festival fetch fever few fiber fiction field figure file film filter final find fine finger finish fire firm first fiscal fish fit fitness fix flag flame flash flat flavor flee flight flip float flock floor flower fluid flush fly foam focus fog foil fold follow food foot force forest forget fork fortune forum forward fossil foster found fox fragile frame frequent fresh friend fringe frog front frost frown frozen fruit fuel fun funny furnace fury future gadget gain galaxy gallery game gap garage garbage garden garlic garment gas gasp gate gather gauge gaze general genius genre gentle genuine gesture ghost giant gift giggle ginger giraffe girl give glad glance glare glass glide glimpse globe gloom glory glove glow glue goat goddess gold good goose gorilla gospel gossip govern gown grab grace grain grant grape grass gravity great green grid grief grit grocery group grow grunt guard guess guide guilt guitar gun gym habit hair half hammer hamster hand happy harbor hard harsh harvest hat have hawk hazard head health heart heavy hedgehog height hello helmet help hen hero hidden high hill hint hip hire history hobby hockey hold hole holiday hollow home honey hood hope horn horror horse hospital host hotel hour hover hub huge human humble humor hundred hungry hunt hurdle hurry hurt husband hybrid ice icon idea identify idle ignore ill illegal illness image imitate immense immune impact impose improve impulse inch include income increase index indicate indoor industry infant inflict inform inhale inherit initial inject injury inmate inner innocent input inquiry insane insect inside inspire install intact interest into invest invite involve iron island isolate issue item ivory jacket jaguar jar jazz jealous jeans jelly jewel job join joke journey joy judge juice jump jungle junior junk just kangaroo keen keep ketchup key kick kid kidney kind kingdom kiss kit kitchen kite kitten kiwi knee knife knock know lab label labor ladder lady lake lamp language laptop large later latin laugh laundry lava law lawn lawsuit layer lazy leader leaf learn leave lecture left leg legal legend leisure lemon lend length lens leopard lesson letter level liar liberty library license life lift light like limb limit link lion liquid list little live lizard load loan lobster local lock logic lonely long loop lottery loud lounge love loyal lucky luggage lumber lunar lunch luxury lyrics machine mad magic magnet maid mail main major make mammal man manage mandate mango mansion manual maple marble march margin marine market marriage mask mass master match material math matrix matter maximum maze meadow mean measure meat mechanic medal media melody melt member memory mention menu mercy merge merit merry mesh message metal method middle midnight milk million mimic mind minimum minor minute miracle mirror misery miss mistake mix mixed mixture mobile model modify mom moment monitor monkey monster month moon moral more morning mosquito mother motion motor mountain mouse move movie much muffin mule multiply muscle museum mushroom music must mutual myself mystery myth naive name napkin narrow nasty nation nature near neck need negative neglect neither nephew nerve nest net network neutral never news next nice night noble noise nominee noodle normal north nose notable note nothing notice novel now nuclear number nurse nut oak obey object oblige obscure observe obtain obvious occur ocean october odor off offer office often oil okay old olive olympic omit once one onion online only open opera opinion oppose option orange orbit orchard order ordinary organ orient original orphan ostrich other outdoor outer output outside oval oven over own owner oxygen oyster ozone pact paddle page pair palace palm panda panel panic panther paper parade parent park parrot party pass patch path patient patrol pattern pause pave payment peace peanut pear peasant pelican pen penalty pencil people pepper perfect permit person pet phone photo phrase physical piano picnic picture piece pig pigeon pill pilot pink pioneer pipe pistol pitch pizza place planet plastic plate play please pledge pluck plug plunge poem poet point polar pole police pond pony pool popular portion position possible post potato pottery poverty powder power practice praise predict prefer prepare present pretty prevent price pride primary print priority prison private prize problem process produce profit program project promote proof property prosper protect proud provide public pudding pull pulp pulse pumpkin punch pupil puppy purchase purity purpose purse push put puzzle pyramid quality quantum quarter question quick quit quiz quote rabbit raccoon race rack radar radio rail rain raise rally ramp ranch random range rapid rare rate rather raven raw razor ready real reason rebel rebuild recall receive recipe record recycle reduce reflect reform refuse region regret regular reject relax release relief rely remain remember remind remove render renew rent reopen repair repeat replace report require rescue resemble resist resource response result retire retreat return reunion reveal review reward rhythm rib ribbon rice rich ride ridge rifle right rigid ring riot ripple risk ritual rival river road roast robot robust rocket romance roof rookie room rose rotate rough round route royal rubber rude rug rule run runway rural sad saddle sadness safe sail salad salmon salon salt salute same sample sand satisfy satoshi sauce sausage save say scale scan scare scatter scene scheme school science scissors scorpion scout scrap screen script scrub sea search season seat second secret section security seed seek segment select sell seminar senior sense sentence series service session settle setup seven shadow shaft shallow share shed shell sheriff shield shift shine ship shiver shock shoe shoot shop short shoulder shove shrimp shrug shuffle shy sibling sick side siege sight sign silent silk silly silver similar simple since sing siren sister situate six size skate sketch ski skill skin skirt skull slab slam sleep slender slice slide slight slim slogan slot slow slush small smart smile smoke smooth snack snake snap sniff snow soap soccer social sock soda soft solar soldier solid solution solve someone song soon sorry sort soul sound soup source south space spare spatial spawn speak special speed spell spend sphere spice spider spike spin spirit split spoil sponsor spoon sport spot spray spread spring spy square squeeze squirrel stable stadium staff stage stairs stamp stand start state stay steak steel stem step stereo stick still sting stock stomach stone stool story stove strategy street strike strong struggle student stuff stumble style subject submit subway success such sudden suffer sugar suggest suit summer sun sunny sunset super supply supreme sure surface surge surprise surround survey suspect sustain swallow swamp swap swarm swear sweet swift swim swing switch sword symbol symptom syrup system table tackle tag tail talent talk tank tape target task taste tattoo taxi teach team tell ten tenant tennis tent term test text thank that theme then theory there they thing this thought three thrive throw thumb thunder ticket tide tiger tilt timber time tiny tip tired tissue title toast tobacco today toddler toe together toilet token tomato tomorrow tone tongue tonight tool tooth top topic topple torch tornado tortoise toss total tourist toward tower town toy track trade traffic tragic train transfer trap trash travel tray treat tree trend trial tribe trick trigger trim trip trophy trouble truck true truly trumpet trust truth try tube tuition tumble tuna tunnel turkey turn turtle twelve twenty twice twin twist two type typical ugly umbrella unable unaware uncle uncover under undo unfair unfold unhappy uniform unique unit universe unknown unlock until unusual unveil update upgrade uphold upon upper upset urban urge usage use used useful useless usual utility vacant vacuum vague valid valley valve van vanish vapor various vast vault vehicle velvet vendor venture venue verb verify version very vessel veteran viable vibrant vicious victory video view village vintage violin virtual virus visa visit visual vital vivid vocal voice void volcano volume vote voyage wage wagon wait walk wall walnut want warfare warm warrior wash wasp waste water wave way wealth weapon wear weasel weather web wedding weekend weird welcome west wet whale what wheat wheel when where whip whisper wide width wife wild will win window wine wing wink winner winter wire wisdom wise wish witness wolf woman wonder wood wool word work world worry worth wrap wreck wrestle wrist write wrong yard year yellow you young youth zebra zero zone zoo".split(" ");
const nfkd = (s: string) => (s.normalize ? s.normalize("NFKD") : s);
export function mnemonic(ent: Uint8Array): string {
  if (ent.length < 16 || ent.length > 32 || ent.length % 4) throw new Error("Entropy must be 16, 20, 24, 28 or 32 bytes (32–64 hex digits).");
  const bits = [...ent, ...sha256(ent)].map((x) => x.toString(2).padStart(8, "0")).join("").slice(0, ent.length * 8 + ent.length / 4);
  return Array.from({ length: bits.length / 11 }, (_, i) => WORDS[parseInt(bits.slice(i * 11, i * 11 + 11), 2)]).join(" ");
}
export const seed = (words: string, pass = "") => hex(pbkdf2(sha512, utf8(nfkd(words)), utf8(nfkd("mnemonic" + pass)), { c: 2048, dkLen: 64 }));

// ---- tools ----
const bytesOf = (i: Inputs) => { const t = String(i.text ?? ""); return i.format === "Hex" ? unhex(t) : i.format === "Base64" ? unb64(t) : utf8(t); };
const pair = (i: Inputs): [string, string] => {
  const a = String(i.a ?? "").trim(), b = String(i.b ?? "").trim();
  if (b) return [a, b];
  const ls = lines(a).map((l) => l.trim()).filter(Boolean);
  if (ls.length !== 2) throw new Error("Give two hashes (two fields, or two lines in the first).");
  return [ls[0], ls[1]];
};
// Test data: a ~4 KB word text, and a copy with 25 of every 60 words (after the first 50) replaced.
const TXT = Array.from({ length: 600 }, (_, i) => WORDS[(i * 37 + i * i) % 2048]).join(" ");
const EDIT = Array.from({ length: 600 }, (_, i) => (i >= 50 && i % 60 < 25 ? "zzz" : WORDS[(i * 37 + i * i) % 2048])).join(" ");
const H = { // hashes from the independent Python port
  txt: "96:Nx4BizNGziYwdkwPJLButj5g5dxN9OUbUoiX63:D4B4ihAkwPC5g1qUbvD", edit: "48:VXxZO1yMtLyPzNy+bzqydGLZwPJVj5rdsf589yO3CzmUYCrlx:Nx4BizNZzLdIwPJVj5W29vbUYC3", other: "96:V8Lgk0fyJGaaZgK/N0N9/xucFiO3EnL1q1DtUL8:V8E1aJGa0gKBUUL1qDtF" };
const cmp = (id: string, name: string): Tool =>
  tool({
    id, name, summary: "Similarity of two ssdeep/CTPH fuzzy hashes: 0 (unrelated) to 100 (same).", group: "crypto",
    in: [{ name: "a", label: "Hash A (or both, one per line)", kind: "long" }, { name: "b", label: "Hash B" }],
    run: (i) => compare(...pair(i)),
    tests: [
      [{ a: H.txt, b: H.txt }, 100],
      [{ a: `${H.txt}\n${H.edit}` }, 57],
      [{ a: H.txt, b: H.other }, 0],
      [{ a: "3:abcdefgh:abc", b: "12:abcdefgh:abc" }, 0], // block sizes 4× apart
      [{ a: "6:AAAAAAAAbcdefgh:x", b: "6:AAAbcdefgh:x" }, 100], // runs >3 trimmed before comparing → identical
      [{ a: "6:AAAAAAAAbcdefgh:x", b: "6:AAAbcdefgh:y" }, 20], // first parts equal, but small block size caps at 6/3 × 10 chars
      [{ a: "3:abcdefgh:", b: "3:abcdefgX:" }, 8], // 88 raw, capped at 3/3 × 8
      [{ a: "3:abcdefgh:", b: "3:abcdeXgh:" }, 0], // no common 7-char run
      [{ a: "96:Nx4BizNGziYwdkwPJLButj5g5dxN9OUbUoiX63:D4B4ihAkwPC5g1qUbvD", b: "96:Nx4BizNGzywdIwPJLButj5WdxN9vbUoiX63:D4B4iyAIwPC5sLbvD" }, 86], // same block size
    ],
  });

export const tools: Tool[] = [
  tool({
    id: "ctph", name: "CTPH (ssdeep)", summary: "Context-triggered piecewise (fuzzy) hash, ssdeep/spamsum format blocksize:sig1:sig2.", group: "crypto",
    in: [{ name: "text", kind: "long" }, { name: "format", label: "Input format", kind: "choice", options: ["UTF-8", "Hex", "Base64"], value: "UTF-8" }],
    run: (i) => ctph(bytesOf(i)),
    tests: [
      [{ text: "", format: "UTF-8" }, "3::"],
      [{ text: "a", format: "UTF-8" }, "3:E:E"],
      [{ text: "abc", format: "UTF-8" }, "3:uG:uG"],
      [{ text: "00000000", format: "Hex" }, "3::"],
      [{ text: "Hello, world!", format: "UTF-8" }, "3:a6/E:asE"],
      [{ text: "The quick brown fox jumps over the lazy dog", format: "UTF-8" }, "3:FJKKIUKact:FHIGi"],
      [{ text: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn+AgYKDhIWGh4iJiouMjY6PkJGSk5SVlpeYmZqbnJ2en6ChoqOkpaanqKmqq6ytrq+wsbKztLW2t7i5uru8vb6/wMHCw8TFxsfIycrLzM3Oz9DR0tPU1dbX2Nna29zd3t/g4eLj5OXm5+jp6uvs7e7v8PHy8/T19vf4+fr7/P3+/wABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj9AQUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVpbXF1eX2BhYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ent8fX5/gIGCg4SFhoeIiYqLjI2Oj5CRkpOUlZaXmJmam5ydnp+goaKjpKWmp6ipqqusra6vsLGys7S1tre4ubq7vL2+v8DBwsPExcbHyMnKy8zNzs/Q0dLT1NXW19jZ2tvc3d7f4OHi4+Tl5ufo6err7O3u7/Dx8vP09fb3+Pn6+/z9/v8AAQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8wMTIzNDU2Nzg5Ojs8PT4/QEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl9gYWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXp7fH1+f4CBgoOEhYaHiImKi4yNjo+QkZKTlJWWl5iZmpucnZ6foKGio6SlpqeoqaqrrK2ur7CxsrO0tba3uLm6u7y9vr/AwcLDxMXGx8jJysvMzc7P0NHS09TV1tfY2drb3N3e3+Dh4uPk5ebn6Onq6+zt7u/w8fLz9PX29/j5+vv8/f7/AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn+AgYKDhIWGh4iJiouMjY6PkJGSk5SVlpeYmZqbnJ2en6ChoqOkpaanqKmqq6ytrq+wsbKztLW2t7i5uru8vb6/wMHCw8TFxsfIycrLzM3Oz9DR0tPU1dbX2Nna29zd3t/g4eLj5OXm5+jp6uvs7e7v8PHy8/T19vf4+fr7/P3+/w==", format: "Base64" }, "24:X+OmvmLeO22LSeKufL6uS+iv+7ym2/eL+u2/m7muTL2fvmT+OmvmLeO22LSeKufj:XDfLTTLTDfLTTf7fTL377fTL3TDfLTTn"],
      [{ text: "h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 h\u00e9llo w\u00f6rld \u2713 ", format: "UTF-8" }, "12:2SYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYSYG:3"],
      [{ text: TXT }, H.txt],
    ],
  }),
  cmp("compare-ssdeephashes", "Compare SSDEEP Hashes"),
  cmp("compare-ctphhashes", "Compare CTPH Hashes"),
  tool({
    id: "bip39-generator", name: "BIP39 Mnemonic", summary: "Generate a BIP39 recovery phrase (English) with its entropy and seed.", group: "crypto",
    in: [
      { name: "words", label: "Word count", kind: "choice", options: ["12", "15", "18", "21", "24"], value: "12" },
      { name: "entropy", label: "Entropy (hex, optional)", hint: "blank = random; sets the word count" },
      { name: "passphrase", label: "Passphrase (optional)", kind: "secret" },
    ],
    run: (i) => {
      const e = String(i.entropy ?? "").trim();
      if (e && !/^(0x)?[0-9a-f\s]+$/i.test(e)) throw new Error("Entropy must be hex.");
      const ent = e ? unhex(e.replace(/^0x/i, "")) : crypto.getRandomValues(new Uint8Array((Number(i.words) || 12) * 4 / 3));
      const m = mnemonic(ent);
      return { mnemonic: m, entropy: hex(ent), seed: seed(m, String(i.passphrase ?? "")) };
    },
    tests: [
      [{ entropy: "00".repeat(16), passphrase: "TREZOR" }, (o) => (o as { mnemonic: string; seed: string }).mnemonic === "abandon ".repeat(11) + "about" && (o as { seed: string }).seed === "c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04"],
      [{ entropy: "7f".repeat(16) }, (o) => (o as { mnemonic: string }).mnemonic === "legal winner thank year wave sausage worth useful legal winner thank yellow"],
      [{ entropy: "80".repeat(16) }, (o) => (o as { mnemonic: string }).mnemonic === "letter advice cage absurd amount doctor acoustic avoid letter advice cage above"],
      [{ entropy: "ff".repeat(16) }, (o) => (o as { mnemonic: string }).mnemonic === "zoo ".repeat(11) + "wrong"],
      [{ entropy: "ff".repeat(32) }, (o) => (o as { mnemonic: string }).mnemonic === "zoo ".repeat(23) + "vote"],
      [{ words: "24" }, (o) => { const w = (o as { mnemonic: string }).mnemonic.split(" "); return w.length === 24 && w.every((x) => WORDS.includes(x)) && mnemonic(unhex((o as { entropy: string }).entropy)) === w.join(" "); }],
    ],
  }),
];
