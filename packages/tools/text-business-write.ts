import { UserError } from "@utopia/util/say";
import { lines, str, tool, utf8, type Bytes, type Field, type Inputs, type Out, type Tool } from "./kit";
import { CASES, rng, TRANSFORMS, words } from "./text-business-lines";

// Writing helpers: spelling and grammar checks, summaries, snippets, reply drafts, stats — all rule-based and offline.
const TXT: Field = { name: "text", kind: "long" };
const S = (i: Inputs, k = "text") => String(i[k] ?? "");

/** Common English misspellings (incl. ones typical in code) → correction. */
export const MISSPELL: Record<string, string> = Object.fromEntries(
  `accomodate:accommodate accomodation:accommodation acheive:achieve acheived:achieved acheivement:achievement accross:across adress:address adresses:addresses agressive:aggressive aggresive:aggressive alot:a_lot allready:already
amatuer:amateur apparant:apparent apparantly:apparently apparrent:apparent arguement:argument assasination:assassination basicly:basically bascially:basically begining:beginning beggining:beginning beleive:believe beleived:believed belive:believe
bizzare:bizarre buisness:business buisiness:business calender:calendar calander:calendar catagory:category catagories:categories cemetary:cemetery changable:changeable cheif:chief collegue:colleague comming:coming commited:committed
commitee:committee comittee:committee completly:completely concious:conscious curiousity:curiosity definately:definitely definatly:definitely definitly:definitely desparate:desperate diffrent:different diffrence:difference dilemna:dilemma
disapear:disappear dissapear:disappear disapoint:disappoint dissapoint:disappoint embarass:embarrass embarassed:embarrassed embarras:embarrass enviroment:environment existance:existence experiance:experience familar:familiar finaly:finally
florescent:fluorescent foriegn:foreign foward:forward freind:friend freinds:friends gaurd:guard goverment:government grammer:grammar garantee:guarantee guarentee:guarantee happend:happened harrass:harass heighth:height hierachy:hierarchy
humourous:humorous ignorence:ignorance immediatly:immediately imediately:immediately independant:independent indispensible:indispensable intresting:interesting interupt:interrupt irrelevent:irrelevant jewelery:jewelry knowlege:knowledge
liason:liaison libary:library lisence:license maintainance:maintenance maintenence:maintenance managment:management millenium:millennium miniscule:minuscule mischievious:mischievous mispell:misspell mispelled:misspelled neccessary:necessary
necessery:necessary neccesary:necessary nessecary:necessary nieghbor:neighbor noticable:noticeable occassion:occasion ocasion:occasion occassionally:occasionally occured:occurred occurence:occurrence occuring:occurring ocurr:occur oppurtunity:opportunity
opportunty:opportunity oportunity:opportunity paralel:parallel parrallel:parallel parliment:parliament pasttime:pastime peice:piece percieve:perceive perseverence:perseverance persistant:persistent posession:possession potatoe:potato
preceed:precede prefered:preferred presance:presence presense:presence prescence:presence priviledge:privilege privelege:privilege probaly:probably proffesional:professional profesional:professional pronounciation:pronunciation
publically:publicly questionaire:questionnaire realy:really reccomend:recommend recomend:recommend recomendation:recommendation recieve:receive recieved:received refered:referred relevent:relevant relevence:relevance religous:religious
remeber:remember rember:remember repitition:repetition resistence:resistance responsability:responsibility rythm:rhythm seperate:separate seperately:separately seperated:separated seperator:separator sargent:sergeant shedule:schedule
scedule:schedule sieze:seize similiar:similar sincerly:sincerely speach:speech succesful:successful successfull:successful sucessful:successful succesfully:successfully successfuly:successfully supercede:supersede suprise:surprise
surprize:surprise tatoo:tattoo tendancy:tendency therefor:therefore threshhold:threshold tommorow:tomorrow tommorrow:tomorrow tomorow:tomorrow tounge:tongue truely:truly truley:truly twelth:twelfth tyrany:tyranny untill:until unforseen:unforeseen
unfortunatly:unfortunately unfortunatelly:unfortunately usualy:usually vaccuum:vacuum vacume:vacuum vegtable:vegetable vehical:vehicle visable:visible wierd:weird wellfare:welfare wich:which wiht:with writting:writing writen:written
yeild:yield teh:the hte:the adn:and taht:that thier:their becuase:because beacuse:because becasue:because wnat:want waht:what jsut:just knwo:know konw:know abotu:about alwasy:always alwyas:always anohter:another concensus:consensus
consistant:consistent contraversy:controversy convinient:convenient decison:decision desicion:decision decieve:deceive enterprenuer:entrepreneur entrepeneur:entrepreneur excercise:exercise exhilerate:exhilarate facinate:fascinate
febuary:february fourty:forty gratefull:grateful greatful:grateful hapen:happen hygene:hygiene incidently:incidentally accidently:accidentally innoculate:inoculate inteligence:intelligence interferance:interference intrest:interest
labratory:laboratory lenght:length lenth:length liesure:leisure mantain:maintain medeval:medieval momento:memento neice:niece ninty:ninety nineth:ninth noone:no_one ommision:omission ommit:omit orginal:original origional:original orignal:original
paticular:particular particulary:particularly peform:perform perfom:perform permanant:permanent playwrite:playwright posible:possible possable:possible pratice:practice propoganda:propaganda purposly:purposely reconize:recognize
referance:reference refrence:reference refernce:reference resturant:restaurant restaraunt:restaurant sence:sense sentance:sentence shoudl:should shuold:should simplier:simpler strenght:strength studing:studying supose:suppose
temperture:temperature tempory:temporary togehter:together transfered:transferred unecessary:unnecessary unneccessary:unnecessary useing:using valuble:valuable wheather:weather whereever:wherever wholy:wholly acknowlege:acknowledge
aquire:acquire aquaintance:acquaintance amoung:among annoucement:announcement anual:annual appearence:appearance attendence:attendance availble:available avaliable:available awfull:awful beautifull:beautiful beatiful:beautiful
commision:commission comparision:comparison competance:competence concieve:conceive conferance:conference critisism:criticism dammage:damage decription:description discription:description develope:develop developement:development
efficent:efficient eigth:eighth eletricity:electricity equiptment:equipment excellant:excellent explaination:explanation feasable:feasible firey:fiery hieght:height heigth:height horrable:horrible identicle:identical imaginery:imaginary
incredable:incredible influance:influence langauge:language mathmatics:mathematics minature:miniature mortage:mortgage naturaly:naturally offical:official outragous:outrageous pavillion:pavilion perhpas:perhaps persue:pursue
politican:politician practicle:practical prevelant:prevalent procede:proceed prominant:prominent psycology:psychology recipt:receipt reciept:receipt rehersal:rehearsal representive:representative responce:response rediculous:ridiculous
secratary:secretary secretery:secretary sophmore:sophomore souvenier:souvenir specificaly:specifically stategy:strategy strech:stretch subtley:subtly sufficent:sufficient supress:suppress surounding:surrounding tolerence:tolerance
vengance:vengeance verison:version wieght:weight withold:withhold wonderfull:wonderful yatch:yacht retreive:retrieve paramter:parameter paramters:parameters paramater:parameter fucntion:function funtion:function retrun:return
reutrn:return intial:initial inital:initial intialize:initialize initalize:initialize sucess:success succes:success reponse:response respone:response requets:requests accesible:accessible compatability:compatibility
compatable:compatible dependancy:dependency dependancies:dependencies existant:existent implmentation:implementation implemenation:implementation instace:instance mesage:message messsage:message overriden:overridden
preferrable:preferable propery:property querys:queries registery:registry remaing:remaining sepcify:specify specifiy:specify suport:support unkown:unknown unknwon:unknown valdiate:validate verfiy:verify wether:whether widht:width
authentification:authentication attribtue:attribute atribute:attribute calcualte:calculate chnage:change configuraiton:configuration conection:connection connnection:connection defualt:default deafult:default delimeter:delimiter
destory:destroy directoy:directory excpetion:exception execption:exception lastest:latest mutliple:multiple permision:permission permisions:permissions postion:position previos:previous proccess:process recursivly:recursively
statment:statement stirng:string strign:string tempalte:template udpate:update upate:update usefull:useful varaible:variable variabel:variable`
    .split(/\s+/).map((p) => p.split(":")).map(([w, r]) => [w, r.replace(/_/g, " ")]),
);
const keepCase = (orig: string, fix: string) => (orig === orig.toUpperCase() && orig.length > 1 ? fix.toUpperCase() : /^[A-Z]/.test(orig) ? fix[0].toUpperCase() + fix.slice(1) : fix);
export const misspellings = (s: string) => lines(s).flatMap((l, n) => Array.from(l.matchAll(/[A-Za-z]+(?:'[a-z]+)?/g), (m) => ({ line: n + 1, col: m.index! + 1, word: m[0], fix: MISSPELL[m[0].toLowerCase()] })).filter((x) => x.fix).map((x) => ({ ...x, fix: keepCase(x.word, x.fix) })));

type Issue = { line: number; col: number; kind: string; text: string; fix: string };
const AN_OK = /^(hour|honest|honor|honour|heir|herb)/i, A_OK = /^(uni|use|usu|uti|ure|eu|one|once|ewe|uk\b)/i;
export function grammar(s: string): Issue[] {
  const out: Issue[] = [];
  lines(s).forEach((l, n) => {
    const at = (m: RegExpMatchArray, kind: string, fix: string, off = 0) => out.push({ line: n + 1, col: m.index! + 1 + off, kind, text: m[0].slice(off), fix });
    for (const m of l.matchAll(/\b(\w+)\s+\1\b/gi)) if (!/^\d+$/.test(m[1]) && m[1].toLowerCase() !== "that" && m[1].toLowerCase() !== "had") at(m, "repeated word", m[1]);
    for (const m of l.matchAll(/\b(a)\s+([a-z]+)/gi)) if (/^[aeiou]/i.test(m[2]) && !A_OK.test(m[2])) at(m, "article", `${m[1] === "A" ? "An" : "an"} ${m[2]}`);
    for (const m of l.matchAll(/\b(an)\s+([a-z]+)/gi)) if (!/^[aeiou]/i.test(m[2]) && !AN_OK.test(m[2])) at(m, "article", `${m[1] === "An" ? "A" : "a"} ${m[2]}`);
    for (const m of l.matchAll(/\b(could|would|should|must|might) of\b/gi)) at(m, "wording", `${m[1]} have`);
    for (const m of l.matchAll(/\b(irregardless)\b/gi)) at(m, "wording", "regardless");
    for (const m of l.matchAll(/\b(your) welcome\b/gi)) at(m, "wording", `${m[1][0]}ou're welcome`);
    for (const m of l.matchAll(/\b(its) (a|an|the|been|not|going|time)\b/gi)) at(m, "wording", `${m[1][0]}t's ${m[2]}`);
    for (const m of l.matchAll(/\b(their|there) (is|are|was|were) (a|an|no|some|many)\b/g)) if (m[1] === "their") at(m, "wording", `there ${m[2]} ${m[3]}`);
    for (const m of l.matchAll(/(?:^|\s)i(?=[\s,.!?']|$)/g)) at(m, "capital", "I", m[0].length - 1);
    for (const m of l.matchAll(/(^|[.!?]["”')]?\s+)([a-z][a-z]*)/g)) if (m[2] !== "i" && !/^(e\.g|i\.e|etc|vs)$/.test(m[2]) && !(n > 0 && m[1] === "" && !/[.!?]["”')]?\s*$/.test(lines(s)[n - 1]) && lines(s)[n - 1].trim())) at(m, "capital", m[2][0].toUpperCase() + m[2].slice(1), m[1].length);
    for (const m of l.matchAll(/(\S) {2,}(?=\S)/g)) at(m, "spacing", `${m[1]} `);
    for (const m of l.matchAll(/(\w) +([,;:!?])/g)) at(m, "spacing", `${m[1]}${m[2]}`);
    for (const m of l.matchAll(/([a-z])([,;!?])([A-Za-z])/g)) at(m, "spacing", `${m[1]}${m[2]} ${m[3]}`);
  });
  return out.sort((a, b) => a.line - b.line || a.col - b.col);
}
const fmtIssue = (x: { line: number; col: number; kind: string; text: string; fix: string }) => `Line ${x.line}:${x.col} ${x.kind}: "${x.text}" → "${x.fix}"`;
const fixSpelling = (s: string) => s.replace(/[A-Za-z]+(?:'[a-z]+)?/g, (w) => (MISSPELL[w.toLowerCase()] ? keepCase(w, MISSPELL[w.toLowerCase()]) : w));

// Sentences and extractive summaries.
const ABBR = /\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|inc|ltd|co|no|fig|approx|dept|est|u\.s)\.$/i;
export const sentences = (s: string) => {
  const out: string[] = [];
  let cur = "";
  for (const part of s.replace(/\s+/g, " ").trim().split(/(?<=[.!?]["”’')\]]?)\s+/)) { cur = cur ? `${cur} ${part}` : part; if (!ABBR.test(cur) && !/\b[A-Z]\.$/.test(cur)) (out.push(cur), (cur = "")); }
  if (cur) out.push(cur);
  return out.filter(Boolean);
};
const STOP = new Set("a an and are as at be been but by can could did do does for from had has have he her his i if in into is it its me my no not of on or our she so than that the their them then there these they this to too us was we were what when which who will with would you your yours just also about more most very".split(" "));
const tokens = (s: string) => (s.toLowerCase().match(/[a-z0-9\u00C0-\u024F']+/g) ?? []).map((w) => w.replace(/'s$/, ""));
const root = (w: string) => w.replace(/(ies)$/, "y").replace(/(?<=\w\w)(es|s)$/, "");
export function summarize(s: string, n: number) {
  const ss = sentences(s), freq = new Map<string, number>();
  for (const w of tokens(s)) if (!STOP.has(w) && w.length > 2) freq.set(root(w), (freq.get(root(w)) ?? 0) + 1);
  const max = Math.max(1, ...freq.values());
  const score = ss.map((x, i) => { const ws = tokens(x).filter((w) => !STOP.has(w) && w.length > 2); return { i, x, v: (ws.reduce((t, w) => t + (freq.get(root(w)) ?? 0) / max, 0) / Math.sqrt(ws.length || 1)) * (i === 0 ? 1.15 : 1) }; });
  return [...score].sort((a, b) => b.v - a.v || a.i - b.i).slice(0, Math.max(1, n)).sort((a, b) => a.i - b.i).map((x) => x.x);
}

export const syllables = (word: string) => {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouy]e|ed)$/, "").replace(/^y/, "");
  return Math.max(1, (w.match(/[aeiouy]{1,2}/g) ?? []).length);
};
const paragraphs = (s: string) => s.split(/\n\s*\n/).filter((p) => p.trim());
const wordList = (s: string) => s.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];
const r1 = (x: number) => Math.round(x * 10) / 10;

// Snippet libraries are plain text: "## name" then the snippet, so they're easy to keep in notes.
const parseLib = (s: string) => { const m = new Map<string, string>(); let name = ""; const buf: string[] = []; const put = () => name && m.set(name, buf.join("\n").trim()); for (const l of lines(s)) { const h = l.match(/^##\s+(.+?)\s*$/); if (h) (put(), (name = h[1]), (buf.length = 0)); else buf.push(l); } put(); if (!m.size && s.trim()) m.set("snippet", s.trim()); return m; };
const showLib = (m: Map<string, string>) => [...m].map(([k, v]) => `## ${k}\n${v}`).join("\n\n");
const pick = (m: Map<string, string>, name: string) => m.get(name) ?? [...m].find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? [...m].find(([k]) => k.toLowerCase().includes(name.toLowerCase()))?.[1];
const kv = (s: string) => Object.fromEntries(lines(s).map((l) => l.match(/^\s*([^:=]+?)\s*[:=]\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1].toLowerCase(), m[2]]));
const fill = (t: string, vals: Record<string, string>) => t.replace(/\{\{\s*([^}|]+?)\s*(?:\|([^}]*))?\}\}/g, (m, k: string, d?: string) => vals[k.toLowerCase()] ?? d ?? m);

// Pseudo-localisation: accented look-alikes, ~35% longer, brackets to spot clipping; placeholders untouched.
const ACC: Record<string, string> = Object.fromEntries([..."abcdeghiklnorstuwyzABCDEGHIKLNORSTUWYZ"].map((c, i) => [c, [..."åƀçđéĝĥîķļñöŕšţûŵýžÅƁÇĐÉĜĤÎĶĻÑÖŔŠŢÛŴÝŽ"][i]]));
const PH = /(\{\{[^}]*\}\}|\{[^}]*\}|%(?:\d+\$)?[@sdif]|<[^>]+>|&\w+;|\\n)/;
const pseudo = (s: string) => { const t = s.split(PH).map((p, i) => (i % 2 ? p : [...p].map((c) => ACC[c] ?? c).join(""))).join(""); return `[${t} ${"~".repeat(Math.max(1, Math.round(s.replace(new RegExp(PH, "g"), "").length * 0.35)))}]`; };
const flatten = (o: Record<string, unknown>, p = ""): [string, string][] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flatten(v as Record<string, unknown>, `${p}${k}.`) : [[`${p}${k}`, String(v)] as [string, string]]));
const parseStrings = (s: string): [string, string][] => {
  if (/^\s*\{/.test(s)) return flatten(JSON.parse(s));
  return lines(s).filter((l) => l.trim()).map((l) => { const m = l.match(/^\s*([\w.-]+)\s*[=:]\s*(.*)$/); return m ? [m[1], m[2].trim().replace(/^"(.*)"$/, "$1")] : [CASES.snake(l).slice(0, 40), l.trim()]; });
};
const esc = { q: (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"'), x: (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") };
const FORMATS: Record<string, (rows: [string, string, string][]) => string> = {
  json: (r) => JSON.stringify(Object.fromEntries(r.map(([k, , t]) => [k, t])), null, 2),
  "ios .strings": (r) => r.map(([k, src, t]) => `/* ${src.replace(/\*\//g, "* /")} */\n"${esc.q(k)}" = "${esc.q(t)}";`).join("\n"),
  "android xml": (r) => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${r.map(([k, , t]) => `  <string name="${k.replace(/[^\w]/g, "_")}">${esc.x(t).replace(/'/g, "\\'").replace(/"/g, '\\"')}</string>`).join("\n")}\n</resources>`,
  "gettext po": (r) => `msgid ""\nmsgstr "Content-Type: text/plain; charset=UTF-8\\n"\n\n${r.map(([k, src, t]) => `msgctxt "${esc.q(k)}"\nmsgid "${esc.q(src)}"\nmsgstr "${src === t ? "" : esc.q(t)}"`).join("\n\n")}`,
};

const EMOJI = `😀 grinning face|happy smile grin joy
😂 tears of joy|laugh lol funny cry haha
🙂 slightly smiling|smile ok fine happy
😊 smiling eyes|blush happy warm sweet
😍 heart eyes|love crush adore beautiful
🥰 smiling with hearts|love affection adore
😘 blowing a kiss|kiss love flirt
😎 sunglasses|cool chill summer
🤔 thinking|think hmm wonder question
😴 sleeping|sleep tired zzz bed night
😢 crying|sad tear upset cry
😭 sobbing|cry sad sob tears
😡 angry|mad rage furious angry
😱 screaming|shock scared fear wow
🤯 mind blown|shock wow amazing explode
🥳 party face|party celebrate birthday fun
😇 halo|angel innocent good
🤗 hug|hug thanks welcome warm
🙄 eye roll|annoyed whatever bored
😬 grimace|awkward nervous oops
🤒 thermometer|sick ill fever unwell
🤮 vomiting|sick gross disgust
🥶 cold face|cold freezing winter ice
🥵 hot face|hot heat summer sweat
👍 thumbs up|yes ok approve good like agree
👎 thumbs down|no bad dislike disagree
👏 clapping|applause congrats bravo well done
🙏 folded hands|please thanks pray hope grateful
👋 waving hand|hello hi bye wave greeting
💪 flexed biceps|strong strength gym workout power
🤝 handshake|deal agreement partner meeting
✌️ victory hand|peace victory two
👌 ok hand|ok perfect fine
🤞 crossed fingers|luck hope wish
👀 eyes|look see watch attention
🧠 brain|smart think idea mind
❤️ red heart|love heart like romance
💔 broken heart|heartbreak sad breakup
🔥 fire|hot fire lit trending flame
✨ sparkles|magic new shiny clean special
⭐ star|star favorite rating best
🌟 glowing star|star shine special
💯 hundred points|perfect score 100 agree
✅ check mark|done yes complete ok correct
❌ cross mark|no wrong cancel error
⚠️ warning|warning caution alert danger
❗ exclamation|important alert attention
❓ question mark|question ask help
💡 light bulb|idea tip insight bright
📌 pushpin|pin important note location
📎 paperclip|attach attachment file
📅 calendar|date schedule event day calendar
⏰ alarm clock|time alarm wake reminder deadline
⏳ hourglass|wait time loading patience
🎉 party popper|party celebrate congratulations tada
🎂 birthday cake|birthday cake celebrate
🎁 gift|present gift birthday surprise christmas
🎄 christmas tree|christmas holiday xmas december
🎃 jack-o-lantern|halloween pumpkin october
💰 money bag|money rich cash profit
💵 dollar banknote|money cash dollar pay
💳 credit card|card pay payment buy
📈 chart increasing|growth up increase trend stocks
📉 chart decreasing|down decrease loss
📊 bar chart|chart data stats report
💼 briefcase|work business job office
🏢 office building|office company work building
🛒 shopping cart|shop shopping buy cart store
📦 package|package box delivery shipping parcel
🚚 delivery truck|delivery truck shipping transport
✈️ airplane|travel flight plane trip airport
🚗 car|car drive road trip
🚲 bicycle|bike cycle ride
🏠 house|home house property
🏖️ beach|beach holiday vacation summer sea
⛰️ mountain|mountain hike outdoors nature
🌍 globe|world earth global travel planet
☀️ sun|sun sunny summer weather bright
🌧️ rain cloud|rain weather wet
❄️ snowflake|snow cold winter
🌈 rainbow|rainbow pride colorful hope
🌙 crescent moon|moon night sleep
🌸 cherry blossom|flower spring blossom pink
🌻 sunflower|flower summer sunny
🌱 seedling|plant grow growth green start
🍀 four leaf clover|luck lucky irish
🍎 red apple|apple fruit healthy food
🍕 pizza|pizza food dinner
🍔 hamburger|burger food lunch
🍣 sushi|sushi japanese food
☕ hot beverage|coffee tea morning drink
🍺 beer|beer drink pub cheers
🍷 wine glass|wine drink dinner
🥂 clinking glasses|cheers celebrate toast champagne
🍰 cake|cake dessert sweet
🍫 chocolate|chocolate sweet treat
🥗 salad|salad healthy food diet
🐶 dog|dog puppy pet
🐱 cat|cat kitten pet
🦄 unicorn|unicorn magic fantasy
🐝 bee|bee busy honey
🦋 butterfly|butterfly change beautiful
⚽ soccer ball|football soccer sport
🏀 basketball|basketball sport
🏃 running|run running exercise fast
🧘 yoga|yoga meditation calm relax
🏆 trophy|win winner award champion prize
🥇 gold medal|first winner gold
🎯 target|goal target aim focus
🚀 rocket|launch rocket fast startup growth ship
💻 laptop|computer laptop work code tech
📱 mobile phone|phone mobile app call
📷 camera|photo camera picture
🎥 movie camera|video film movie
🎵 musical note|music song note
🎧 headphones|music listen podcast audio
📚 books|books study read learn library
✏️ pencil|write edit pencil draft
📝 memo|note write memo list
📣 megaphone|announce announcement marketing loud
📢 loudspeaker|announcement public news
🔔 bell|notification bell alert reminder
🔒 locked|lock secure private security password
🔑 key|key password access unlock
🔍 magnifying glass|search find look zoom
🔧 wrench|fix tool settings repair
⚙️ gear|settings config gear system
🧩 puzzle piece|puzzle problem solve piece
🧪 test tube|test experiment science lab
🐛 bug|bug error insect debug
🛠️ hammer and wrench|build tools fix maintenance
📍 round pushpin|location place map
🗺️ world map|map travel route
🏥 hospital|hospital health doctor
💊 pill|medicine health pill
❤️‍🩹 mending heart|healing recovery care
👶 baby|baby child newborn
👪 family|family parents kids home
💍 ring|wedding engagement marriage ring
👑 crown|king queen royal best
💎 gem|diamond gem premium valuable
🎓 graduation cap|graduation school university degree
🙌 raising hands|celebrate hooray praise yay
🤩 star-struck|excited amazing wow starstruck
😅 sweat smile|relief phew nervous laugh
😉 winking|wink joke flirt
🤫 shushing|secret quiet shh
🤷 shrug|dunno whatever unsure idk
🆕 new button|new fresh latest
🆓 free button|free gratis
🔗 link|link url chain connect
⏩ fast-forward|fast skip forward next
♻️ recycling|recycle eco environment green
🌿 herb|nature green leaf natural
🕐 one o'clock|time clock hour`.split("\n").map((l) => { const [head, kws] = l.split("|"); const sp = head.indexOf(" "); return { e: head.slice(0, sp), name: head.slice(sp + 1), kw: `${head.slice(sp + 1)} ${kws}`.toLowerCase().split(/\s+/) }; });

const LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum".split(" ");
function lorem(unit: string, count: number, start: boolean, r: () => number) {
  const head = ["lorem", "ipsum", "dolor", "sit", "amet"];
  let k = 0;
  const word = () => (start && k < head.length ? head[k++] : LOREM[Math.floor(r() * LOREM.length)]);
  const sentence = (n = 6 + Math.floor(r() * 9)) => { const ws = Array.from({ length: n }, (_, j) => word() + (j > 2 && j < n - 2 && r() < 0.12 ? "," : "")); const s = ws.join(" ").replace(/,$/, ""); return `${s[0].toUpperCase()}${s.slice(1)}.`; };
  if (unit === "words") return sentence(Math.max(1, count));
  if (unit === "sentences") return Array.from({ length: count }, () => sentence()).join(" ");
  return Array.from({ length: count }, () => Array.from({ length: 4 + Math.floor(r() * 4) }, () => sentence()).join(" ")).join("\n\n");
}

const T = (id: string, name: string, summary: string, fields: Field[], run: (i: Inputs) => Out, tests: [Inputs, Out | ((o: Out) => boolean)][]): Tool => tool({ id, name, summary, group: "text", in: fields, run, tests });
const ARTICLE = "Solar panels turn sunlight into electricity for homes. The price of solar panels has fallen sharply over the last decade. Many people now install panels on their roofs. Cheaper solar panels mean more homes can make their own electricity. Batteries store power for the evening. Some towns even share electricity between homes. The weather was nice yesterday.";
const SNIPS = "## greeting\nHi {{name}}, thanks for reaching out!\n\n## follow up\nHi {{name}},\nJust checking in on {{topic|our last chat}}.";

export const tools: Tool[] = [
  T("check-spelling-locally", "Check Spelling", "Find common misspellings offline, or fix them in place.", [TXT, { name: "mode", kind: "choice", options: ["list", "fix"], value: "list" }],
    (i) => (i.mode === "fix" ? fixSpelling(S(i)) : misspellings(S(i)).map((x) => `Line ${x.line}:${x.col} "${x.word}" → "${x.fix}"`).join("\n") || "No misspellings found."),
    [[{ text: "I recieve teh mail.\nDefinately Wierd", mode: "list" }, 'Line 1:3 "recieve" → "receive"\nLine 1:11 "teh" → "the"\nLine 2:1 "Definately" → "Definitely"\nLine 2:12 "Wierd" → "Weird"'], [{ text: "Alot of TEH work", mode: "fix" }, "A lot of THE work"], [{ text: "All good here.", mode: "list" }, "No misspellings found."]]),
  T("check-explicit-text-spelling-grammar", "Check Spelling & Grammar", "Flag misspellings, repeated words, a/an, capitals, spacing and common slips like “could of”.", [TXT],
    (i) => { const sp = misspellings(S(i)).map((x) => ({ line: x.line, col: x.col, kind: "spelling", text: x.word, fix: x.fix })); return [...sp, ...grammar(S(i))].sort((a, b) => a.line - b.line || a.col - b.col).map(fmtIssue).join("\n") || "No issues found."; },
    [[{ text: "i think the the plan is a idea. we could of done it ,really." }, 'Line 1:1 capital: "i" → "I"\nLine 1:9 repeated word: "the the" → "the"\nLine 1:25 article: "a idea" → "an idea"\nLine 1:33 capital: "we" → "We"\nLine 1:36 wording: "could of" → "could have"\nLine 1:51 spacing: "t ," → "t,"'],
      [{ text: "It was an hour. A unicorn ran.  Then teh end." }, 'Line 1:30 spacing: ".  " → ". "\nLine 1:38 spelling: "teh" → "the"'], [{ text: "Fine text, all good." }, "No issues found."]]),
  T("text.spellcheck-code", "Spell-check Source Code", "Find common misspellings in code and docs, inside identifiers like camelCase and snake_case too.", [{ name: "files", kind: "files" }],
    (i) => { const fs = i.files as Bytes[], hits = fs.flatMap((f) => lines(str(f.data)).flatMap((l, n) => Array.from(l.matchAll(/[A-Za-z][A-Za-z0-9_]*/g)).flatMap((m) => words(m[0]).filter((w) => MISSPELL[w.toLowerCase()]).map((w) => `${f.name}:${n + 1}: ${w} → ${keepCase(w, MISSPELL[w.toLowerCase()])}`)))); return [...new Set(hits)].join("\n") || `No misspellings found in ${fs.length} file${fs.length === 1 ? "" : "s"}.`; },
    [[{ files: [{ name: "a.ts", mime: "", data: utf8("const recievedMsg = 1;\n// TODO: seperate the paramters\nlet ok = 2;") }, { name: "b.md", mime: "", data: utf8("Fine text") }] }, "a.ts:1: recieved → received\na.ts:2: seperate → separate\na.ts:2: paramters → parameters"],
      [{ files: [{ name: "c.py", mime: "", data: utf8("def run(): pass") }] }, "No misspellings found in 1 file."]]),
  T("choose-a-snippet-with-fill-in-fields", "Fill In a Snippet", "Pick a snippet from your library and fill its {{fields}} (with optional {{field|default}}).",
    [{ name: "library", kind: "long", value: SNIPS, hint: "## name\\nsnippet with {{fields}}" }, { name: "snippet", label: "Snippet name" }, { name: "values", kind: "long", hint: "name: Ann\ntopic: the invoice" }],
    (i) => { const lib = parseLib(S(i, "library")), t = S(i, "snippet") ? pick(lib, S(i, "snippet")) : [...lib.values()][0]; if (t === undefined) throw new UserError("{m}", { m: `No snippet called "${S(i, "snippet")}". Have: ${[...lib.keys()].join(", ")}` }); return fill(t, kv(S(i, "values"))); },
    [[{ library: SNIPS, snippet: "follow", values: "Name: Ann" }, "Hi Ann,\nJust checking in on our last chat."], [{ library: SNIPS, snippet: "greeting", values: "" }, "Hi {{name}}, thanks for reaching out!"], [{ library: "Plain {{x}}", values: "x = 1" }, "Plain 1"]]),
  T("store-retrieve-snippets-on-demand", "Snippet Library", "Keep reusable text snippets in one note: get, add, delete, list or search them.",
    [{ name: "library", kind: "long", value: SNIPS }, { name: "action", kind: "choice", options: ["get", "add", "delete", "list", "search"], value: "get" }, { name: "name", label: "Snippet name or search" }, { name: "text", label: "Snippet text (for add)", kind: "long" }],
    (i) => {
      const lib = parseLib(S(i, "library")), name = S(i, "name").trim();
      if (i.action === "list") return [...lib.keys()].join("\n");
      if (i.action === "search") return [...lib].filter(([k, v]) => `${k}\n${v}`.toLowerCase().includes(name.toLowerCase())).map(([k]) => k).join("\n") || "No matches.";
      if (i.action === "add") { if (!name) throw new UserError("Give the snippet a name"); lib.set(name, S(i).trim()); return showLib(lib); }
      if (i.action === "delete") { const k = [...lib.keys()].find((x) => x.toLowerCase() === name.toLowerCase()); if (!k) throw new UserError("{m}", { m: `No snippet called "${name}"` }); lib.delete(k); return showLib(lib); }
      const t = pick(lib, name);
      if (t === undefined) throw new UserError("{m}", { m: `No snippet called "${name}"` });
      return t;
    },
    [[{ library: SNIPS, action: "get", name: "Greeting" }, "Hi {{name}}, thanks for reaching out!"], [{ library: SNIPS, action: "add", name: "bye", text: "See you!" }, `${SNIPS}\n\n## bye\nSee you!`], [{ library: SNIPS, action: "delete", name: "greeting" }, "## follow up\nHi {{name}},\nJust checking in on {{topic|our last chat}}."], [{ library: SNIPS, action: "search", name: "checking" }, "follow up"], [{ library: SNIPS, action: "list" }, "greeting\nfollow up"]]),
  T("draft-a-reply", "Draft a Reply", "Draft an email or message reply: greets the sender by name, answers in your chosen tone and quotes their questions.",
    [{ name: "message", kind: "long" }, { name: "intent", kind: "choice", options: ["yes", "no", "thanks", "need more info", "acknowledge"], value: "acknowledge" }, { name: "tone", kind: "choice", options: ["friendly", "formal", "brief"], value: "friendly" }, { name: "me", label: "Your name" }],
    (i) => draftReply(S(i, "message"), String(i.intent ?? "acknowledge"), String(i.tone ?? "friendly"), S(i, "me")),
    [[{ message: "Hi Sam,\n\nCan we move the call to Friday? Also, did you get the invoice?\n\nThanks,\nPriya", intent: "yes", tone: "friendly", me: "Sam" }, "Hi Priya,\n\nThanks for your message. Yes, that works for me, happy to go ahead.\n\n> Can we move the call to Friday?\n\n> Also, did you get the invoice?\n\nBest,\nSam"],
      [{ message: "Please send the report.", intent: "no", tone: "formal", me: "" }, "Hello,\n\nThank you for your email. Unfortunately, I am unable to accommodate this request at this time.\n\nKind regards"], [{ message: "Lunch?\n— Jo", intent: "thanks", tone: "brief" }, "Jo,\n\nMuch appreciated.\n\n> Lunch?\n\nThanks"]]),
  T("duplicate-word-finder", "Duplicate Word Finder", "Find doubled words (“the the”) and words you use over and over.", [TXT, { name: "common", label: "Include common words (the, and…)", kind: "bool", value: false }],
    (i) => { const s = S(i), doubled = lines(s).flatMap((l, n) => Array.from(l.matchAll(/\b(\p{L}+)\s+\1\b/giu), (m) => `${m[0]} (line ${n + 1})`)), counts = new Map<string, number>(); for (const w of tokens(s)) if (i.common || (!STOP.has(w) && w.length > 1)) counts.set(w, (counts.get(w) ?? 0) + 1); return { doubled, repeated: Object.fromEntries([...counts].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) }; },
    [[{ text: "The plan plan is good.\nThe plan is is great, a good plan." }, { doubled: ["plan plan (line 1)", "is is (line 2)"], repeated: { plan: 4, good: 2 } }], [{ text: "the the", common: true }, { doubled: ["the the (line 1)"], repeated: { the: 2 } }]]),
  T("repeated-phrase-finder", "Repeated Phrase Finder", "Find phrases of 2–6 words that you repeat.", [TXT, { name: "min", label: "Shortest phrase (words)", kind: "number", value: 2 }, { name: "max", label: "Longest phrase (words)", kind: "number", value: 6 }],
    (i) => {
      const lo = Math.max(1, n0(i.min, 2)), hi = Math.max(lo, n0(i.max, 6)), counts = new Map<string, number>();
      for (const sent of sentences(S(i).replace(/\n+/g, ". "))) { const ws = tokens(sent); for (let k = lo; k <= hi; k++) for (let j = 0; j + k <= ws.length; j++) { const p = ws.slice(j, j + k); if (p.every((w) => STOP.has(w))) continue; const key = p.join(" "); counts.set(key, (counts.get(key) ?? 0) + 1); } }
      const rep = [...counts].filter(([, c]) => c > 1), keep = rep.filter(([p, c]) => !rep.some(([q, d]) => q !== p && d === c && ` ${q} `.includes(` ${p} `)));
      return keep.sort((a, b) => b[1] - a[1] || b[0].split(" ").length - a[0].split(" ").length || (a[0] < b[0] ? -1 : 1)).map(([p, c]) => `${c}× ${p}`).join("\n") || "No repeated phrases.";
    },
    [[{ text: "At the end of the day we ship. At the end of the day we rest. We ship fast.", max: 7 }, "2× at the end of the day we\n2× we ship"], [{ text: "No repeats in this one." }, "No repeated phrases."]]),
  T("paragraph-counter", "Paragraph Counter", "Count paragraphs, sentences and words, with averages.", [TXT],
    (i) => { const ps = paragraphs(S(i)), wc = ps.map((p) => wordList(p).length); return { paragraphs: ps.length, sentences: ps.reduce((t, p) => t + sentences(p).length, 0), words: wc.reduce((a, b) => a + b, 0), averageWordsPerParagraph: ps.length ? r1(wc.reduce((a, b) => a + b, 0) / ps.length) : 0, longestParagraphWords: Math.max(0, ...wc) }; },
    [[{ text: "One two. Three!\n\n\nFour five six seven.\n  \nEight" }, { paragraphs: 3, sentences: 4, words: 8, averageWordsPerParagraph: 2.7, longestParagraphWords: 4 }], [{ text: "  " }, { paragraphs: 0, sentences: 0, words: 0, averageWordsPerParagraph: 0, longestParagraphWords: 0 }]]),
  T("text.stats", "Text Statistics & Readability", "Words, sentences, reading time, Flesch reading ease and grade level.", [TXT],
    (i) => {
      const s = S(i), ws = wordList(s), ss = sentences(s).length || (ws.length ? 1 : 0), syl = ws.reduce((t, w) => t + syllables(w), 0);
      const fre = ws.length ? r1(206.835 - 1.015 * (ws.length / ss) - 84.6 * (syl / ws.length)) : 0, fk = ws.length ? r1(0.39 * (ws.length / ss) + 11.8 * (syl / ws.length) - 15.59) : 0;
      return { characters: [...s].length, charactersNoSpaces: [...s.replace(/\s/g, "")].length, words: ws.length, sentences: ss, paragraphs: paragraphs(s).length, syllables: syl, averageWordsPerSentence: ss ? r1(ws.length / ss) : 0, readingMinutes: r1(ws.length / 230), speakingMinutes: r1(ws.length / 130), fleschReadingEase: fre, fleschKincaidGrade: fk };
    },
    [[{ text: "The cat sat on the mat." }, { characters: 23, charactersNoSpaces: 18, words: 6, sentences: 1, paragraphs: 1, syllables: 6, averageWordsPerSentence: 6, readingMinutes: 0, speakingMinutes: 0, fleschReadingEase: 116.1, fleschKincaidGrade: -1.4 }],
      [{ text: "Beautiful organizations communicate.\n\nReadability matters." }, { characters: 58, charactersNoSpaces: 53, words: 5, sentences: 2, paragraphs: 2, syllables: 20, averageWordsPerSentence: 2.5, readingMinutes: 0, speakingMinutes: 0, fleschReadingEase: -134.1, fleschKincaidGrade: 32.6 }]]),
  T("summarize-text-offline-with-its-original-sentences", "Summarize (Original Sentences)", "Pick the most important sentences from the text, in their original order.", [TXT, { name: "sentences", kind: "number", value: 3 }],
    (i) => summarize(S(i), n0(i.sentences, 3)).join(" "),
    [[{ text: ARTICLE, sentences: 2 }, "Solar panels turn sunlight into electricity for homes. Cheaper solar panels mean more homes can make their own electricity."], [{ text: "Just one sentence here", sentences: 3 }, "Just one sentence here"]]),
  T("summarize-supplied-text", "Summarize Text", "Boil text down to its key points as a bulleted list.", [TXT, { name: "length", kind: "choice", options: ["short", "medium", "long"], value: "short" }],
    (i) => { const ss = sentences(S(i)), n = { short: Math.max(1, Math.round(ss.length * 0.2)), medium: Math.max(2, Math.round(ss.length * 0.35)), long: Math.max(3, Math.round(ss.length * 0.5)) }[String(i.length ?? "short")] ?? 3; return summarize(S(i), Math.min(n, ss.length)).map((x) => `• ${x}`).join("\n"); },
    [[{ text: ARTICLE, length: "short" }, "• Solar panels turn sunlight into electricity for homes."], [{ text: ARTICLE, length: "long" }, (o) => String(o).split("\n").length === 4 && String(o).startsWith("• Solar panels turn sunlight")]]),
  T("smart-quotes", "Smart Quotes ↔ Straight", "Turn curly quotes and apostrophes into straight ones, or the reverse.", [TXT, { name: "to", kind: "choice", options: ["straight", "curly"], value: "straight" }],
    (i) => (i.to === "curly" ? S(i).replace(/(^|[\s([{\u2014\u2013-])"/g, "$1\u201c").replace(/"/g, "\u201d").replace(/(^|[\s([{\u2014\u2013-])'/g, "$1\u2018").replace(/'/g, "\u2019") : TRANSFORMS["straight quotes"](S(i))),
    [[{ text: "\u201cIt\u2019s \u2018ok\u2019,\u201d she said \u2033", to: "straight" }, "\"It's 'ok',\" she said \""], [{ text: "\"It's 'fine'\" (\"yes\")", to: "curly" }, "\u201cIt\u2019s \u2018fine\u2019\u201d (\u201cyes\u201d)"]]),
  T("text-cleaner", "Text Cleaner", "Tidy pasted text: trim lines, squeeze spaces and blank lines, drop invisible characters, optionally strip HTML, emoji and curly quotes.",
    [TXT, { name: "blank", label: "Remove all blank lines", kind: "bool", value: false }, { name: "quotes", label: "Straighten quotes", kind: "bool", value: false }, { name: "html", label: "Strip HTML tags", kind: "bool", value: false }, { name: "emoji", label: "Remove emoji", kind: "bool", value: false }],
    (i) => {
      let s = S(i).replace(/\r\n?/g, "\n").replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "").replace(/\u00a0/g, " ");
      if (i.html) s = s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      if (i.emoji) s = s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\ufe0f\u200d]/gu, "");
      if (i.quotes) s = TRANSFORMS["straight quotes"](s);
      s = lines(s).map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n");
      return (i.blank ? s.replace(/\n{2,}/g, "\n") : s.replace(/\n{3,}/g, "\n\n")).trim();
    },
    [[{ text: "  Hello\u200b   world  \n\n\n\n\tnext\u00a0line " }, "Hello world\n\nnext line"], [{ text: "<p>Hi &amp; bye 😀🎉</p>\n\n<p>\u201cok\u201d</p>", html: true, emoji: true, quotes: true, blank: true }, "Hi & bye\n\"ok\""]]),
  T("invoke-explicit-selected-text-actions", "Text Actions", "Apply one quick action to a piece of text: change case, sort, trim, encode and more.", [TXT, { name: "action", kind: "choice", options: Object.keys(TRANSFORMS), value: "uppercase" }],
    (i) => { const f = TRANSFORMS[String(i.action)]; if (!f) throw new UserError("Unknown action. Try: {a0}", { a0: Object.keys(TRANSFORMS).join(", ") }); return f(S(i)); },
    [[{ text: "hello world", action: "title case" }, "Hello World"], [{ text: "b\na\nb", action: "unique lines" }, "b\na"], [{ text: "a b&c", action: "url encode" }, "a%20b%26c"]]),
  T("transform-explicit-text", "Transform Text (Pipeline)", "Run text through several actions in order, e.g. “trim lines, remove empty lines, sort lines”.", [TXT, { name: "steps", kind: "long", value: "trim lines, remove empty lines", hint: Object.keys(TRANSFORMS).join(", ") }],
    (i) => S(i, "steps").split(/[,\n>|]+/).map((x) => x.trim().toLowerCase()).filter(Boolean).reduce((s, step) => { const f = TRANSFORMS[step]; if (!f) throw new UserError("{m}", { m: `Unknown step "${step}". Steps: ${Object.keys(TRANSFORMS).join(", ")}` }); return f(s); }, S(i)),
    [[{ text: "  pear \n\napple\n  Fig", steps: "trim lines, remove empty lines, sort lines, uppercase" }, "APPLE\nFIG\nPEAR"], [{ text: "Hello World", steps: "snake case > reverse text" }, "dlrow_olleh"]]),
  T("localize-interface-copy", "Localize Interface Copy", "Turn UI strings into iOS, Android, gettext or JSON files, or pseudo-localize them to test layouts; placeholders stay intact.",
    [{ name: "strings", kind: "long", hint: "welcome = Welcome, {name}!\nSave changes" }, { name: "action", kind: "choice", options: ["export", "pseudo-localize"], value: "export" }, { name: "format", kind: "choice", options: Object.keys(FORMATS), value: "json" }],
    (i) => { const rows = parseStrings(S(i, "strings")).map(([k, v]) => [k, v, i.action === "pseudo-localize" ? pseudo(v) : v] as [string, string, string]); return FORMATS[String(i.format ?? "json")](rows); },
    [[{ strings: "welcome = Welcome, {name}!\nSave changes", action: "export", format: "ios .strings" }, '/* Welcome, {name}! */\n"welcome" = "Welcome, {name}!";\n/* Save changes */\n"save_changes" = "Save changes";'],
      [{ strings: '{"home":{"title":"Hi %s"}}', action: "pseudo-localize", format: "json" }, '{\n  "home.title": "[Ĥî %s ~]"\n}'],
      [{ strings: "btn = Don't <b>go</b>", action: "export", format: "android xml" }, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <string name="btn">Don\\\'t &lt;b&gt;go&lt;/b&gt;</string>\n</resources>']]),
  T("look-up-matching-emoji", "Find Emoji", "Search emoji by meaning: type a word like “celebrate” or “money”.", [{ name: "query", value: "celebrate" }, { name: "limit", kind: "number", value: 8 }],
    (i) => { const q = tokens(S(i, "query")); const hits = EMOJI.map((e, k) => ({ e, k, v: q.reduce((t, w) => t + (e.kw.includes(w) ? 3 : e.kw.some((x) => x.startsWith(w) && w.length > 2) ? 1 : 0), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v || a.k - b.k).slice(0, n0(i.limit, 8)); return hits.map((h) => `${h.e.e} ${h.e.name}`).join("\n") || "No match. Try a simpler word."; },
    [[{ query: "celebrate", limit: 3 }, "🥳 party face\n🎉 party popper\n🎂 birthday cake"], [{ query: "money cash", limit: 2 }, "💰 money bag\n💵 dollar banknote"], [{ query: "zzqx" }, "No match. Try a simpler word."]]),
  T("lorem-ipsum", "Lorem Ipsum", "Placeholder text by words, sentences or paragraphs; give a seed to get the same text again.",
    [{ name: "unit", kind: "choice", options: ["paragraphs", "sentences", "words"], value: "paragraphs" }, { name: "count", kind: "number", value: 3 }, { name: "start", label: "Start with “Lorem ipsum…”", kind: "bool", value: true }, { name: "seed", kind: "number", hint: "optional" }],
    (i) => lorem(String(i.unit ?? "paragraphs"), Math.max(1, n0(i.count, 3)), i.start !== false, rng(i.seed === undefined || i.seed === "" ? undefined : Number(i.seed))),
    [[{ unit: "words", count: 5, start: true, seed: 1 }, "Lorem ipsum dolor sit amet."], [{ unit: "paragraphs", count: 2, start: true, seed: 3 }, (o) => { const p = String(o).split("\n\n"); return p.length === 2 && p[0].startsWith("Lorem ipsum dolor sit amet") && p.every((x) => /^[A-Z][a-z ,]+\.( [A-Z][a-z ,]+\.)+$/.test(x)); }],
      [{ unit: "sentences", count: 3, start: false, seed: 9 }, (o) => (String(o).match(/\./g) ?? []).length === 3 && !String(o).startsWith("Lorem ipsum dolor")]]),
];

function n0(v: unknown, d: number) { return v === undefined || v === "" || v === null || Number.isNaN(Number(v)) ? d : Number(v); }

function draftReply(msg: string, intent: string, tone: string, me: string) {
  const ls = lines(msg).map((l) => l.trim()), sign = ls.findIndex((l) => /^(thanks|thank you|best|regards|kind regards|best regards|cheers|sincerely|warm regards|all the best|best wishes|many thanks)[,!.]?$/i.test(l));
  let who = sign >= 0 ? ls.slice(sign + 1).find(Boolean) ?? "" : "";
  if (!who) { const last = ls.filter(Boolean).pop() ?? "", m = last.match(/^(?:[-–—~]\s*)([A-Z][\w'-]+(?: [A-Z][\w'-]+)?)$/); if (m) who = m[1]; }
  who = who.split(/\s+/)[0] ?? "";
  const questions = sentences(ls.filter((l, k) => (sign < 0 || k < sign) && !/^(hi|hello|dear|hey)\b/i.test(l)).join(" ")).filter((s) => s.endsWith("?"));
  const L = {
    friendly: { hi: who ? `Hi ${who},` : "Hi,", open: "Thanks for your message. ", bye: me ? `Best,\n${me}` : "Best", yes: "Yes, that works for me, happy to go ahead.", no: "Unfortunately I won't be able to do this, but thanks for thinking of me.", thanks: "I really appreciate it!", "need more info": "Could you share a few more details so I can help?", acknowledge: "Got it. I'll take a look and get back to you soon." },
    formal: { hi: who ? `Dear ${who},` : "Hello,", open: "Thank you for your email. ", bye: me ? `Kind regards,\n${me}` : "Kind regards", yes: "I am pleased to confirm that this works for me.", no: "Unfortunately, I am unable to accommodate this request at this time.", thanks: "I greatly appreciate your help.", "need more info": "Could you please provide some further details?", acknowledge: "I confirm receipt and will respond shortly." },
    brief: { hi: who ? `${who},` : "Hi,", open: "", bye: me || "Thanks", yes: "Yes, that works.", no: "Sorry, I can't do this.", thanks: "Much appreciated.", "need more info": "Can you send more details?", acknowledge: "Got it, will reply soon." },
  }[tone] ?? ({} as never);
  const parts = [L.hi, `${L.open}${(L as Record<string, string>)[intent] ?? L.acknowledge}`];
  if (questions.length && intent !== "no") parts.push(...questions.map((q) => `> ${q}`));
  parts.push(L.bye);
  return parts.join("\n\n");
}

