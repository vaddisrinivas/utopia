// App families: the catalog's apps grouped by what they are for, so Discover can group results, an app can offer "Other ways to use this",
// and "Create new app" can start from a template. A family is found from the app's id and name (no new key in app files).
// The first family whose words match wins, so the order below is the tie-break.

export type Family = { id: string; label: string; icon: string; words: RegExp };

export const FAMILIES: Family[] = [
  { id: "play", label: "Play, stories and quests", icon: "puzzle-outline", words: /\b(story|stories|quest|hunt|caption|scenarios?|party-game)\b/ },
  { id: "tasks", label: "Tasks and checklists", icon: "format-list-checks", words: /\b(todo|to-do|tasks?|checklists?|chores?|action-items?|reminders?|inbox|focus|errands?|goals?|steps|routine|onboarding|packing|countdown)\b/ },
  { id: "notes", label: "Notes and journal", icon: "note-edit-outline", words: /\b(notes?|journal|diary|memo|snippets?|jot|pad|gratitude|reflect\w*|prompts?|writing|reading-log|logbook)\b/ },
  { id: "money", label: "Money, budget and bills", icon: "wallet-outline", words: /\b(budget|expenses?|money|bills?|invoices?|billable|savings?|net|worth|tax|spend|allowance|cash|debt|loan|income|payroll|price|cost|rent|subscriptions?|wallet|finance\w*)\b/ },
  { id: "health", label: "Health and habits", icon: "heart-outline", words: /\b(health|habits?|meds?|medication|sleep|mood|symptoms?|allergy|water|nutri\w*|diet|cycle|fit|fitness|gym|run|running|yoga|workout|steps|mindful\w*|breath\w*|sit|meditat\w*|baby|pain|anxiety|alcohol|calm|therapy|vitals?|weight|calorie\w*)\b/ },
  { id: "people", label: "People and contacts", icon: "account-group-outline", words: /\b(crm|contacts?|clients?|friends?|family|referrals?|network|alumni|people|follow-?ups?|relationships?|guests?|members?|team|squad\w*|volunteers?|donors?)\b/ },
  { id: "events", label: "Events, trips and planning", icon: "calendar-outline", words: /\b(events?|trips?|travel|party|wedding|calendar|schedule|itinerary|meetings?|agenda|planner|plan|holiday|birthday|appointments?|booking\w*|rsvp|standup)\b/ },
  { id: "inventory", label: "Inventory and collections", icon: "package-variant-closed", words: /\b(inventory|collections?|assets?|stock|pantry|wardrobe|library|shelf|gear|register|tools?|supplies|catalog|wishlist|equipment|parts|batch)\b/ },
  { id: "food", label: "Food and cooking", icon: "silverware-fork-knife", words: /\b(food|recipes?|meals?|groceries|grocer\w*|cook\w*|kitchen|menu|coffee|tea|wine|beer|bake\w*|bakery|chef)\b/ },
  { id: "home", label: "Home, pets and garden", icon: "home", words: /\b(home|hearth|house\w*|pets?|plants?|garden\w*|car|bike|appliance|meter|maintenance|repair|fuel|tires?|aquarium|lawn|furniture|move|moving|laundry)\b/ },
  { id: "learning", label: "Study and learning", icon: "school", words: /\b(study|courses?|flashcards?|gradebook|reading|books?|lessons?|language|lingo|quiz|exam|homework|school|class\w*|learn\w*|vocab\w*|practice)\b/ },
  { id: "work", label: "Work and projects", icon: "briefcase-outline", words: /\b(projects?|kanban|hiring|jobs?|jobapp|time|timesheet|support|tickets?|sales|freelance|leads?|pipeline|okrs?|sprint|release|roadmap|candidates?|business|shop|store|orders?|ad|ads|campaign\w*)\b/ },
  { id: "fun", label: "Games, media and hobbies", icon: "gamepad-variant-outline", words: /\b(game\w*|music|movies?|anime|shows?|hobby|hobbies|photo\w*|art|draw\w*|podcasts?|audio\w*|video|film|sketch\w*|craft\w*|puzzle\w*|trivia|fish\w*|bird\w*|sport\w*)\b/ },
  { id: "3d", label: "3D and AR", icon: "augmented-reality", words: /^$/ }, // filed by category only ("3D & AR"): no word in a name says it
];
export const OTHER: Family = { id: "other", label: "More apps", icon: "apps", words: /^$/ };

type Named = { name: string; utopia: { id: string; category?: string } };
/** The words a family looks at: the app's id and name, hyphens and all. */
const words = (p: Named) => `${p.utopia.id} ${p.name}`.toLowerCase();
/** Where an app whose name says nothing lands: by its catalog category. */
const BY_CATEGORY: Record<string, string> = { Work: "work", Home: "home", Family: "people", Travel: "events", Food: "food", Health: "health", Fitness: "health", Money: "money", Fun: "fun", Games: "fun", "3D & AR": "3d", Hobbies: "fun", Study: "learning", Social: "people", Tools: "tasks", Workspace: "work" };
/** Which family an app belongs to: by the words in its id and name, else by its category; `other` when nothing fits. */
export const familyOf = (p: Named): Family => FAMILIES.find((f) => f.words.test(words(p))) ?? familyById(BY_CATEGORY[p.utopia.category ?? ""] ?? "") ?? OTHER;
export const familyById = (id: string): Family | undefined => [...FAMILIES, OTHER].find((f) => f.id === id);

/** Apps grouped by family, in the families' order, then `other`; empty families left out. */
export function byFamily<T extends Named>(apps: T[]): { family: Family; apps: T[] }[] {
  const map = new Map<string, T[]>();
  for (const a of apps) (map.get(familyOf(a).id) ?? map.set(familyOf(a).id, []).get(familyOf(a).id)!).push(a);
  return [...FAMILIES, OTHER].flatMap((family) => (map.has(family.id) ? [{ family, apps: map.get(family.id)! }] : []));
}

/**
 * The ways to use one app: its relatives of the same base. The base and every preset that extends it, so any of them shows the others.
 * `presets` maps a preset's id to the id it extends (the catalog's apps/presets files).
 */
export function waysOf<T extends { utopia: { id: string } }>(id: string, apps: T[], presets: Record<string, string>): T[] {
  const base = presets[id] ?? id;
  const ids = new Set([base, ...Object.keys(presets).filter((k) => presets[k] === base)]);
  return apps.filter((a) => ids.has(a.utopia.id) && a.utopia.id !== id).sort((a, b) => (a.utopia.id === base ? -1 : b.utopia.id === base ? 1 : a.utopia.id < b.utopia.id ? -1 : 1));
}
