// Test data: the REST connectors Utopia once had built in (now only MCP servers you add). They still exercise the REST transport,
// sign-in and relay paths that an app's own connector uses.
import type { Connector } from "../../../packages/runtime/connector";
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
