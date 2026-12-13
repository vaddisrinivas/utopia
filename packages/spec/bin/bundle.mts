#!/usr/bin/env -S npx tsx
// Prints the spec 2 app schema as one JSON document (the parts and A2UI's schemas embedded): what the Pages build publishes at /spec/v2.json.
import { bundleV2 } from "../src/validate";

process.stdout.write(JSON.stringify(bundleV2(), null, 2) + "\n");
