import { tools as calc } from "../src/utopia/tools/devutil-calc";
import { tools as codes } from "../src/utopia/tools/devutil-codes";
import { tools as color } from "../src/utopia/tools/devutil-color";
import { tools as crypto } from "../src/utopia/tools/devutil-crypto";
import { tools as design } from "../src/utopia/tools/devutil-design";
import { tools as dev } from "../src/utopia/tools/devutil-dev";
import { tools as encode } from "../src/utopia/tools/devutil-encode";
import { tools as media } from "../src/utopia/tools/devutil-media";
import { tools as pki } from "../src/utopia/tools/devutil-pki";
import { tools as scan } from "../src/utopia/tools/devutil-scan";
import { tools as font } from "../src/utopia/tools/devutil-font";
import { tools as svg } from "../src/utopia/tools/devutil-svg";
import { tools as text } from "../src/utopia/tools/devutil-text";
import { tools as time } from "../src/utopia/tools/devutil-time";
import { testTools } from "./toolHarness";

testTools([...encode, ...crypto, ...pki, ...time, ...calc, ...codes, ...color, ...design, ...text, ...svg, ...font, ...media, ...dev, ...scan]);
