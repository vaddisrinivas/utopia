// Every native's permission, registered before anything runs. Pure imports only: package.ts loads this in node tests and scripts. Order is the docs' order.
import "./legacy";
import "./ble";
import "./serial";
import "./background";
import "../runner/agentsNative";
import "./ar";
