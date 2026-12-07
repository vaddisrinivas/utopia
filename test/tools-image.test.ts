import { tools as image } from "../src/utopia/tools/image";
import { tools as design } from "../src/utopia/tools/image-design";
import { testTools } from "./toolHarness";

testTools([...image, ...design]);
