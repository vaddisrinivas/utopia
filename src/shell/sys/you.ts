// Settings › You: your name, once. Apps read it (read-only) and sharing uses it as the name the others see (apps/system/you.utopia.json).
import { myName, setMyName } from "../../../packages/device/profile";
import { toast } from "../../renderer/ui";
import { ops, system } from "../capabilities";
import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("you");

ops("you", { save: ["Save your name (apps read it, sharing shows it; it stays on this device)", "name:string", (a) => { setMyName(String(a.name ?? "")); toast(w("Saved")); }] });
export const you = system("you", app, () => ({ name: myName() }));
