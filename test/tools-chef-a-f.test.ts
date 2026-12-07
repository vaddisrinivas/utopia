import { testTools } from "./toolHarness";
import { tools as crypto } from "../src/utopia/tools/chef-a-f-crypto";
import { tools as css } from "../src/utopia/tools/chef-a-f-css";
import { tools as data } from "../src/utopia/tools/chef-a-f-data";
import { tools as dev } from "../src/utopia/tools/chef-a-f-dev";
import { tools as disasm } from "../src/utopia/tools/chef-a-f-disasm";
import { tools as enigma } from "../src/utopia/tools/chef-a-f-enigma";
import { tools as files } from "../src/utopia/tools/chef-a-f-files";
import { tools as fuzzy } from "../src/utopia/tools/chef-a-f-fuzzy";
import { tools as text } from "../src/utopia/tools/chef-a-f-text";

testTools([...crypto, ...text, ...data, ...css, ...dev, ...disasm, ...enigma, ...files, ...fuzzy]);

it("shipped pi table matches the BigInt computation", async () => {
  const { piBig, piWords } = await import("../src/utopia/tools/chef-a-f-lib");
  expect([...piWords()]).toEqual([...piBig()]);
});
