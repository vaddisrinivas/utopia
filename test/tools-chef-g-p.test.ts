import { tools as asn1 } from "../src/utopia/tools/chef-g-p-asn1";
import { tools as cipher } from "../src/utopia/tools/chef-g-p-cipher";
import { tools as gost } from "../src/utopia/tools/chef-g-p-gost";
import { tools as pgp } from "../src/utopia/tools/chef-g-p-pgp";
import { tools as hash } from "../src/utopia/tools/chef-g-p-hash";
import { tools as net } from "../src/utopia/tools/chef-g-p-net";
import { tools as js } from "../src/utopia/tools/chef-g-p-js";
import { tools as json } from "../src/utopia/tools/chef-g-p-json";
import { tools as media } from "../src/utopia/tools/chef-g-p-media";
import { tools as math } from "../src/utopia/tools/chef-g-p-math";
import { tools as text } from "../src/utopia/tools/chef-g-p-text";
import { testTools } from "./toolHarness";

testTools([...hash, ...gost, ...net, ...asn1, ...pgp, ...cipher, ...text, ...math, ...json, ...js, ...media]);
