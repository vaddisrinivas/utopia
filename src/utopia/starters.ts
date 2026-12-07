import food from "../../apps/food.utopia.json";
import habits from "../../apps/habits.utopia.json";
import myDay from "../../apps/my-day.utopia.json";
import showcase from "../../apps/showcase.utopia.json";
import card from "../../apps/business-card.utopia.json";
import money from "../../apps/money.utopia.json";
import notes from "../../apps/notes.utopia.json";
import type { UtopiaPackage } from "./package";

/** Installed on first run, on every platform. */
export const STARTERS = [showcase, notes, money, card, habits, food, myDay] as unknown as UtopiaPackage[];
