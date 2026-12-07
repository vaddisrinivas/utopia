import type { Tool } from "./kit";
import { tools as biz } from "./text-business-biz";
import { tools as charset } from "./text-business-charset";
import { tools as diff } from "./text-business-diff";
import { tools as doc } from "./text-business-doc";
import { tools as fancy } from "./text-business-fancy";
import { tools as lines } from "./text-business-lines";
import { tools as social } from "./text-business-social";
import { tools as write } from "./text-business-write";

// The text-business bucket: text, social and small-business tools, split by theme.
export const tools: Tool[] = [...fancy, ...lines, ...charset, ...doc, ...biz, ...write, ...social, ...diff];
