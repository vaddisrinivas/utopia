import { tools as text } from "../packages/tools/chef-q-z";
import { tools as cipher } from "../packages/tools/chef-q-z-cipher";
import { tools as data } from "../packages/tools/chef-q-z-data";
import { tools as encode } from "../packages/tools/chef-q-z-encode";
import { tools as hash } from "../packages/tools/chef-q-z-hash";
import { tools as media } from "../packages/tools/chef-q-z-media";
import { testTools } from "./toolHarness";

testTools([...text, ...encode, ...cipher, ...hash, ...data, ...media]);
