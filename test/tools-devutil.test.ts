import { tools as calc } from "../packages/tools/devutil-calc";
import { tools as codes } from "../packages/tools/devutil-codes";
import { tools as color } from "../packages/tools/devutil-color";
import { tools as crypto } from "../packages/tools/devutil-crypto";
import { tools as design } from "../packages/tools/devutil-design";
import { tools as dev } from "../packages/tools/devutil-dev";
import { tools as encode } from "../packages/tools/devutil-encode";
import { tools as media } from "../packages/tools/devutil-media";
import { tools as pki } from "../packages/tools/devutil-pki";
import { tools as scan } from "../packages/tools/devutil-scan";
import { tools as font } from "../packages/tools/devutil-font";
import { tools as svg } from "../packages/tools/devutil-svg";
import { tools as text } from "../packages/tools/devutil-text";
import { tools as time } from "../packages/tools/devutil-time";
import { testTools } from "./toolHarness";

testTools([...encode, ...crypto, ...pki, ...time, ...calc, ...codes, ...color, ...design, ...text, ...svg, ...font, ...media, ...dev, ...scan]);
