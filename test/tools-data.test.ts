import { tools as csv } from "../src/utopia/tools/dataCsv";
import { tools as db } from "../src/utopia/tools/dataDb";
import { tools as json } from "../src/utopia/tools/dataJson";
import { tools as markup } from "../src/utopia/tools/dataMarkup";
import { testTools } from "./toolHarness";

testTools([...csv, ...json, ...markup, ...db]);
