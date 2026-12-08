import { tools as csv } from "../packages/tools/dataCsv";
import { tools as db } from "../packages/tools/dataDb";
import { tools as json } from "../packages/tools/dataJson";
import { tools as markup } from "../packages/tools/dataMarkup";
import { testTools } from "./toolHarness";

testTools([...csv, ...json, ...markup, ...db]);
