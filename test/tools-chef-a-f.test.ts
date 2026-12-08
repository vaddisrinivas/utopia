import { testTools } from "./toolHarness";
import { tools as crypto } from "../packages/tools/chef-a-f-crypto";
import { tools as css } from "../packages/tools/chef-a-f-css";
import { tools as data } from "../packages/tools/chef-a-f-data";
import { tools as dev } from "../packages/tools/chef-a-f-dev";
import { tools as disasm } from "../packages/tools/chef-a-f-disasm";
import { tools as enigma } from "../packages/tools/chef-a-f-enigma";
import { tools as files } from "../packages/tools/chef-a-f-files";
import { tools as fuzzy } from "../packages/tools/chef-a-f-fuzzy";
import { tools as text } from "../packages/tools/chef-a-f-text";

testTools([...crypto, ...text, ...data, ...css, ...dev, ...disasm, ...enigma, ...files, ...fuzzy]);

it("shipped pi table matches the BigInt computation", async () => {
  const { piBig, piWords } = await import("../packages/tools/chef-a-f-lib");
  expect([...piWords()]).toEqual([...piBig()]);
});
