import food from "../../apps/food.utopia.json";
import habits from "../../apps/habits.utopia.json";
import myDay from "../../apps/my-day.utopia.json";
import showcase from "../../apps/showcase.utopia.json";
import card from "../../apps/business-card.utopia.json";
import money from "../../apps/money.utopia.json";
import notes from "../../apps/notes.utopia.json";
import type { UtopiaPackage } from "../runtime/package";
import { v2to1 } from "../../packages/spec/src/v1to2";

/** Installed on first run, on every platform. */
export const STARTERS = ([showcase, notes, money, card, habits, food, myDay] as unknown as Record<string, unknown>[]).map((f) => v2to1(f) as unknown as UtopiaPackage); // spec 2 files, compiled
