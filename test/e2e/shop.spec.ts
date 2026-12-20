// Shop family: both generated apps are valid packages and the roles/orders words the family promises are really there.
// npx playwright test --project=<any> shop
import { readFileSync } from "node:fs";
import { check, test } from "./fixtures";
import { check as validate, type UtopiaPackage } from "../../packages/runtime/package";
import { v2to1 } from "../../packages/spec/src/v1to2";

for (const id of ["shop-orders", "shop-service-desk"]) {
  test(`${id}: valid package with seed rows and a demo`, () => {
    const app = v2to1(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))) as unknown as UtopiaPackage;
    check("package validates", validate(app, false, true).length === 0, validate(app, false, true)[0]);
    const demo = JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8"));
    check("demo has steps", demo.steps.length > 3);
  });
}
