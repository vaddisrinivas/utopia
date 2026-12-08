// The built-in connectors (docs/design/connectors.md): plain JSON, loaded the first time one is needed (src/utopia/connectors.ts).
// Add one: a JSON file here (by hand, or `npx tsx scripts/connector.mts <openapi spec> …`), then list it below.
import type { Connector } from "../../src/utopia/connector";
import drime from "./drime.json";
import github from "./github.json";
import googleBooks from "./google-books.json";
import googleCalendar from "./google-calendar.json";
import googleTasks from "./google-tasks.json";
import linear from "./linear.json";
import n8n from "./n8n.json";
import notion from "./notion.json";
import webhook from "./webhook.json";

export const CONNECTORS: Record<string, Connector> = Object.fromEntries(([notion, googleTasks, googleCalendar, linear, github, n8n, webhook, googleBooks, drime] as Connector[]).map((c) => [c.id, c]));
