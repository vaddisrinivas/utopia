import { tools as text } from "../src/utopia/tools/chef-q-z";
import { tools as cipher } from "../src/utopia/tools/chef-q-z-cipher";
import { tools as data } from "../src/utopia/tools/chef-q-z-data";
import { tools as encode } from "../src/utopia/tools/chef-q-z-encode";
import { tools as hash } from "../src/utopia/tools/chef-q-z-hash";
import { tools as media } from "../src/utopia/tools/chef-q-z-media";
import { testTools } from "./toolHarness";

testTools([...text, ...encode, ...cipher, ...hash, ...data, ...media]);
