// A1: give every app in apps/ a `utopia.category`: keyword rules over its id, name and description, then a prefix table for app families and a table for what the rules get wrong.
// `npx tsx scripts/categorize.mts` prints counts and the least certain; `--write` writes the apps and specs/*.jsonl back in their own style.
// An app or spec that already has a category keeps it. No AI calls.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { CATEGORIES, lint, type Category, type UtopiaPackage } from "../packages/runtime/package";

/** Words that point at each category; each may take a plural "s". A word in the id or name counts twice. */
const WORDS: Record<Category, string> = {
  Games: "\\b\\B", "3D & AR": "\\b\\B", Workspace: "\\b\\B", // never guessed from words: a game is filed by the games folder, a 3D app by its author
  Home: "home|house|address|household|chore|clean\\w*|laundry|declutter|tidy|bin|trash|recycl\\w*|compost\\w*|garden\\w*|plant|lawn|yard|mow\\w*|repair|diy|appliance|filter|meter|thermostat|energy|solar|power|utility|utilities|rent|lease|tenant|landlord|move|moving|mover|unpack\\w*|furniture|paint|pest|leak|smoke|room|roommate|housemate|mortgage|wardrobe|closet|clothes|outfit|warranty|warranties|manual|serial|valuables|emergency|batteries|gas|winter|seasonal|upkeep|handyman|restock\\w*|herb|prune|pruning|tree|soil|repot\\w*|seed|seedling|harvest|watering|plumb\\w*|vacuum|hvac|inspection|inventory|shelter|tools?|smart home|sensors?|gadget|raised beds?",
  Food: "food|meal|recipe|cook\\w*|bake\\w*|baking|bakery|kitchen|grocer\\w*|grocery|groceries|pantry|fridge|freezer|leftover|snack|lunch|dinner|breakfast|brunch|menu|coffee|tea|wine|beer|whisky|whiskey|spirits|cocktail|sourdough|ferment\\w*|brew\\w*|roast\\w*|cafe|restaurant|eat|eating|dine|takeout|sauce|spice|cheese|bread|cake|potluck|dish|dishes|farmers|ingredient|latte|espresso|bean|grinder|tasting|fruit|veg\\w*|chef|bbq|grill|pizza|bites|meat|bar|milk|cuisine|foodie|staples?|aisles?",
  Money: "money|budget\\w*|bill|spend\\w*|spent|expense|saving|save|debt|loan|cash|pay|payment|paycheck|paid|salary|income|tax\\w*|invoice|receipt|price|pricing|coupon|loyalty|points|cashback|refund|subscription|worth|invest\\w*|fx|currency|currencies|wallet|allowance|pocket|tip|split|dues|fee|fund|purchase|cost|costing|fare|overdraft|envelope|jar|credit|owe|owed|owes|iou|lent|ledger|financ\\w*|account|profit|revenue|earn\\w*|takings|dollar|interest|afford\\w*|cheap|frugal|deposit|claim|insurance|bonus|renewal|spare change|promo",
  Health: "health|healthy|medic\\w*|med|meds|pill|dose|dosage|doctor|dentist|dental|tooth|teeth|symptom|pain|migraine|headache|allerg\\w*|blood|sugar|heart|hr|hrv|pulse|sleep\\w*|nap|dream|mood|anxiety|anxious|stress\\w*|therap\\w*|thought|coping|cope|calm|meditat\\w*|mindful\\w*|breath\\w*|wellbeing|wellness|self-care|burnout|worry|worries|gratitude|grateful|thankful|sober\\w*|alcohol\\w*|drinking|dry|caffeine|hydrat\\w*|glass|glasses|fluid|intake|calorie|macro|protein|nutri\\w*|nutrition|vitamin|supplement|fasting|weight|weigh\\w*|body|injur\\w*|physio\\w*|rehab|posture|eye|period|ovulation|menstrual|fertility|lab|vaccine|vaccination|clinic|hospital|midwife|flare|journal\\w*|reflect\\w*|emotion|feeling|mental|trigger|urge|craving|habit|sunlight|sauna|plunge|skin|skincare|side effect|caregiver|prescription|refill|screen|detox|relax\\w*|wind-down|mantra|joy|resting|bedtime|cbt|hunger|fullness|recovery|drink",
  Fitness: "fitness|fit|gym|workout|exercise|train|training|run|running|runner|race|marathon|5k|jog\\w*|step|bike|biking|cycling|cyclist|ride|swim\\w*|yoga|pilates|stretch\\w*|mobility|hiit|kettlebell|lift|lifting|squat|push-?up|pull-?up|plank|jump|rope|boxing|martial|karate|tai chi|climb\\w*|boulder\\w*|rowing|dance|sport\\w*|tennis|pickleball|golf|soccer|football|basketball|baseball|hockey|volleyball|throw|athlete|coach\\w*|drill|league|fixture|lineup|squad|player|pace|miles|reps|cardio|flexibility|balance training|warm-?up|warmup|foam|muscle|strength|endurance|hike|hiking|trail|walk|walking|pr|pb|game day|free throws?|pose|calories burned|progress photo",
  Work: "work\\w*|job|career|interview|resume|cv|client|customer|business\\w*|meeting|agenda|minutes|standup|stand-up|project|task|todo|to-do|kanban|sprint|okr|kpi|deadline|freelance\\w*|billable|hourly|shift|timesheet|timetrack|hiring|hire|candidate|onboard\\w*|crm|lead|deal|pipeline|sales|order|supplier|vendor|wholesale|shop|salon|email|inbox|follow-?up|followup|outreach|network\\w*|referral|proposal|contract|grant|office|focus\\w*|pomodoro|deep work|productiv\\w*|priorit\\w*|decision|content|release|bug|sop|procedure|colleague|boss|manager|mentor|mentee|one-on-one|1on1|quote|estimate|portfolio|pitch\\w*|raise|promotion|offer|payroll|staff|employee|asset|equipment|campaign|ad|ads|marketing|newsletter|launch|roadmap|milestone|risk|resource|stakeholder|hackathon|stall|market|retainer|reply|nudge|template|application|company|quarter\\w*|objective|weekly review|action items?|blocker|kudos|async|judging|registrants|sponsor\\w*|walk-ins|no-show|stock-take|stocktake|leave|overtime|day off|days off|time blocks?",
  Study: "study|studies|learn\\w*|school|class|classes|classroom|homework|exam|test|tests|lesson|course|flashcard|vocab\\w*|vocabulary|language|word|words|grammar|verb|noun|phrase|spelling|math\\w*|science|tutor\\w*|teach\\w*|teacher|grade|gradebook|student|pupil|revision|revise|kata|coding|paper|research|mnemonic|spaced|memori\\w*|recall|curriculum|term|semester|university|college|degree|thesis|essay|lecture|skill|french|spanish|japanese|german|italian|chinese|mandarin|korean|kanji|deck|rubric|attendance|behaviour|behavior|immersion|language exchange|problems?|field trips?|substitute",
  Travel: "travel\\w*|trip|flight|fly|airport|airline|packing|carry-on|luggage|suitcase|passport|visa|itinerar\\w*|hotel|stay|vacation|road trip|camp\\w*|campsite|destination|sightsee\\w*|tour|abroad|country|countries|city|cities|place|spot|route|commute\\w*|transit|bus|metro|subway|car|vehicle|fuel|petrol|mpg|mileage|ev|charg\\w*|parking|park|rideshare|taxi|carpool\\w*|tyre|tire|wash|wax|mechanic|driving|road|toll|border|beach|bucket|honeymoon|seat|valet|stop|gem|explore|journey|cruise|wander\\w*|airfare|odometer",
  Family: "family|families|kid|kids|child|children|baby|babies|toddler|nappy|nappies|diaper|parent\\w*|mum|mom|dad|preg\\w*|pregnan\\w*|babysit\\w*|sitter|nanny|reward|pet|dog|puppy|cat|kitten|vet|aquarium|litter|toy|outgrown|lunchbox|growth|advent|tradition|grandparent|spouse|couple|chorechamps|feeding|groom\\w*|kick|hospital bag|nursery|pocket-money|sibling|son|daughter|kidchef|school run|scout|gold stars?",
  Hobbies: "hobby|hobbies|collect\\w*|coin|stamp|vinyl|comic|shell|sneaker|shoe|craft\\w*|knit\\w*|crochet|yarn|sew\\w*|stitch\\w*|quilt\\w*|pottery|ceramic|clay|resin|painting|drawing|draw|sketch\\w*|doodle\\w*|art|artist|photo\\w*|photograph\\w*|camera|lens|film|music\\w*|musician|guitar|piano|ukulele|song|chord|scale|sheet music|choir|metronome|instrument|repertoire|tempo|band|bird\\w*|birding|fishing|fish|tackle|angling|astronomy|star|telescope|meteor|observ\\w*|stargaz\\w*|night sky|nature|insect|rock|woodwork\\w*|wood|lumber|build|lego|book|read|reading|reader|novel|author|writing|write|poetry|poem|story|stories|puzzle|rubik|cube|speedcub\\w*|magic|bonsai|museum|gallery|exhibition|palette|pattern|crate|wear|pairs|releases|drops|shelf|page|pages|creative|prompt|digs|spins|grooves?|edit|shots|walks|gear|species|sightings|outings|life list|feeder|trading cards?",
  Social: "friend|social\\w*|community|communities|neighbo\\w*|party|parties|event|invite|invitation|guest|rsvp|potluck|club|meetup|volunteer\\w*|donat\\w*|charity|charities|pledge|fundraiser|fundrais\\w*|raffle|auction|church|temple|prayer|faith|congregation|gift|santa|thank-you|thanks|birthday|wedding|date night|dating|relationship|contact|group|swap|lend\\w*|lending|borrow\\w*|block party|street|citizen|neighborhood|neighbourhood|celebration|reunion|host\\w*|gathering|crew|catch-up|connection|people|members?|directory|announce\\w*|signup|sign-up|greeting|holiday cards?|card list|favours?|favors?|found|lost|free stuff|circle|setup|seating|registry|in need|together",
  Fun: "fun|game|gaming|gamer|play\\w*|quiz\\w*|trivia|score|scores|tournament|bracket|fantasy|movie|films|cinema|tv|series|show|shows|episode|anime|manga|watch|watchlist|binge|podcast|playlist|concert|gig|gigs|setlist|festival|board game|tabletop|video game|backlog|achievement|dice|bingo|joke|emoji|duel|arcade|karaoke|streaming|comedy|audiobook|waiver|trade|standings|picks|completion|pixel\\w*|reel\\w*|earbud|listen\\w*|memory|word game|reflex|confetti|facts|nightpicks|chess|go games?|documentar\\w*|videos?|tickets?",
  Tools: "calculator|calc|convert\\w*|converter|stopwatch|scan\\w*|qr|barcode|notepad|memo|snippet|clipboard|utility|workflow|automation|shortcut|battery|charger|wifi|device|gadget|weather|forecast|rain|gauge|bookmark|read later|readlater|link|backup|audio|loop|sound|random|picker|dashboard|kit element|across your apps",
};
/** App families that share an id prefix (clones of one app) go together. */
const SUITES: Record<string, Category> = {
  "notes-": "Tools", "readlater-": "Tools", "clubpage-": "Social", "pagepulse-": "Hobbies", "recallcards-": "Study", "solecase-": "Hobbies", "goal-": "Work", "standup-": "Work",
  "chorechamps-": "Family", "pet-": "Family", "scalebook-": "Hobbies", "gym-": "Fitness", "preg-": "Family", "gigstub-": "Fun", "earbud-": "Fun", "focus-": "Work", "kanban-": "Work",
  "thera-": "Health", "todo-": "Work", "doc-": "Health", "fit-": "Fitness", "kidchef-": "Family", "reelnote-": "Fun", "tabletop-": "Fun", "journal-": "Health", "crm-": "Work",
  "cycle-": "Health", "freelance-": "Work", "cardvault-": "Hobbies", "invoice-": "Money", "squadsheet-": "Fitness", "nutri-": "Health", "chess-": "Fun",
};
/** Single apps the rules get wrong or can't place. */
const TABLE: Record<string, Category> = {
  "away-travel": "Fitness", "baby-sleep-nap": "Family", "battery-health": "Tools", "bedtime-routine": "Family", "bill-due": "Money", "book-quotes": "Hobbies",
  "bulk-bins": "Food", "capsule-trip": "Travel", "card-watch": "Money", "carpool-credits": "Travel", "checkout-list": "Travel", "clean-up-crew": "Social",
  "community-garden-tasks": "Social", "deal-radar": "Money", "dog-walking": "Work", "dog-walks": "Family", "drawing-skills": "Hobbies", "equipment-checkout": "Fitness",
  "fare-tracker": "Travel", "farm-box": "Food", "fast-break-meals": "Health", "fave-orders": "Food", "film-diary": "Fun", "fishing-trips": "Hobbies", "fuel-saver": "Travel",
  "garage-pricing": "Travel", "gift-cards": "Work", "gig-board": "Work", "hearth-before-after": "Home", "hearth-chore-points": "Family", "hearth-drill-log": "Home",
  "hearth-expiry-watch": "Home", "hearth-go-bag": "Home", "hearth-holiday-tasks": "Family", "hearth-materials-list": "Home", "hearth-meal-train": "Social",
  "hearth-mover-quotes": "Home", "hearth-new-home-tasks": "Home", "hearth-project-steps": "Home", "hearth-warranty-claims": "Home", "homebrew-batch": "Food",
  "homestretch-projects": "Study", "hourly-rate": "Work", "house-meeting": "Home", "key-lending": "Home", "kid-milestones": "Family", "kids-cook": "Family",
  "lawn-routes": "Work", "lexi-hunt": "Fun", "loyalty-stamps": "Work", "lucky-climb": "Fun", "meeting-room-bookings": "Work", "meter-timer": "Travel", "my-day": "Tools",
  "notes": "Tools", "order-tracker": "Food", "outgrown-clothes": "Family", "park-ride": "Travel", "photo-spots": "Hobbies", "pilates-moves": "Fitness", "plant-collection": "Home",
  "player-stats": "Fitness", "plug-reminders": "Travel", "practice-log": "Hobbies", "price-increase": "Work", "price-list": "Work", "pta-agenda": "Family",
  "reading-log": "Study", "repair-cafe": "Social", "room-compare": "Travel", "running-shoes": "Fitness", "school-run-list": "Family", "screen-time": "Family",
  "seating-chart": "Study", "self-care-menu": "Health", "stock-take": "Work", "streak-writing-words": "Hobbies", "tap-sprint": "Fun", "team-roster": "Fitness",
  "tech-kit": "Travel", "tool-repair-queue": "Social", "tooth-tracker": "Family", "trip-budget": "Travel", "volunteer-shifts": "Social", "waiting-on": "Work",
  "walk-ins": "Work", "water-quality": "Hobbies", "where-to-eat": "Food", "workflows": "Tools",
};

const RE = Object.fromEntries(CATEGORIES.map((c) => [c, new RegExp(`(?<![\\w-])(?:${WORDS[c]})(?:s|es)?(?![\\w-])`, "g")])) as Record<Category, RegExp>;
const hits = (re: RegExp, text: string) => new Set([...text.matchAll(re)].map((m) => m[0].replace(/(s|x|ch|sh)es$|(?<!s)s$/, "$1"))); // "plant" and "plants" count once
/** Each category's score, best first, and the margin over the runner-up (how sure the rules are). */
export function categorize(id: string, name: string, description: string) {
  const title = `${id.replace(/-/g, " ")} ${name}`.toLowerCase(), about = description.toLowerCase();
  const scores = CATEGORIES.map((c) => ({ c, n: 2 * hits(RE[c], title).size + hits(RE[c], about).size, words: [...new Set([...`${title} ${about}`.matchAll(RE[c])].map((m) => m[0]))] })).sort((a, b) => b.n - a.n);
  const suite = Object.keys(SUITES).find((p) => id.startsWith(p)), table = TABLE[id] ?? (suite && SUITES[suite]);
  return { category: table ?? (scores[0].n ? scores[0].c : undefined), margin: table ? Infinity : scores[0].n - scores[1].n, scores };
}

/** The object with `category` right after `color`, as forge writes it. */
const withCategory = <T extends object>(o: T, category: string) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => k === "color" ? [[k, v], ["category", category]] : [[k, v]])) as T;
/** Insert `"category"` after the first `"color"` in the file's own spacing (compact, indented or Python's), so only that key shows in a diff. */
const insert = (text: string, category: string, want: unknown) => {
  const out = text.replace(/"color":(\s*)"[^"]*",(\s*)/, (m, a, b) => `${m}"category":${a}${JSON.stringify(category)},${b}`);
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(want)) throw new Error(`can't place "category" in ${text.slice(0, 60)}`);
  return out;
};

if (process.argv[1]?.endsWith("categorize.mts")) {
  const write = process.argv.includes("--write"), byId = new Map<string, string>(), count: Record<string, number> = {}, unsure: string[] = [], none: string[] = [];
  let kept = 0, changed = 0, specs = 0;
  for (const file of readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort()) {
    const text = readFileSync(`apps/${file}`, "utf8"), pkg = JSON.parse(text) as UtopiaPackage, { id } = pkg.utopia, r = categorize(id, pkg.name, pkg.description);
    const category = pkg.utopia.category ?? r.category;
    if (!category) { none.push(`${id}: ${pkg.description}`); continue; }
    byId.set(id, category);
    count[category] = (count[category] ?? 0) + 1;
    if (pkg.utopia.category) { kept++; continue; }
    if (r.margin !== Infinity) unsure.push(`${r.margin}\t${id}\t${category}\t${r.scores.slice(0, 3).map((s) => `${s.c} ${s.n} (${s.words.join(", ")})`).join(" · ")}\t${pkg.description.slice(0, 70)}`);
    const out = { ...pkg, utopia: withCategory(pkg.utopia, category) };
    if (lint(out).some((w) => w.startsWith("category"))) throw new Error(`${file}: ${category} isn't a category`);
    const written = insert(text, category, out);
    changed++;
    if (write) writeFileSync(`apps/${file}`, written);
  }
  if (none.length) throw new Error(`no rule matches these; add them to TABLE:\n${none.join("\n")}`);
  // Specs get their app's category (an id's duplicate lines too).
  for (const file of readdirSync("specs").filter((f) => f.endsWith(".jsonl")).sort()) {
    const lines = readFileSync(`specs/${file}`, "utf8").split("\n").map((line) => {
      const spec = line.trim() ? JSON.parse(line) as { id: string; category?: string } : undefined, category = spec && byId.get(spec.id);
      if (!spec || !category || spec.category) return line;
      specs++;
      return insert(line, category, withCategory(spec, category));
    });
    if (write) writeFileSync(`specs/${file}`, lines.join("\n"));
  }
  console.log(`${write ? "categorized" : "would categorize"} ${changed} apps and ${specs} spec lines; ${kept} apps kept theirs`);
  console.log(Object.fromEntries(Object.entries(count).sort((a, b) => b[1] - a[1])));
  const n = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 30);
  console.log(`least certain ${n} of ${unsure.length} the rules placed (score margin over the runner-up):\n${unsure.sort((a, b) => parseFloat(a) - parseFloat(b)).slice(0, n).join("\n")}`);
}
