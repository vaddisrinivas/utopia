import { tools as image } from "../packages/tools/image";
import { tools as design } from "../packages/tools/image-design";
import { testTools } from "./toolHarness";

testTools([...image, ...design]);
