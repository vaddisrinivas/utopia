// First in the app's entry (index.js). Hermes has no crypto, and modules draw keys while they load; a file's own lines run only after all of
// its imports, so a source put in place in the layout comes too late. No other source: without this one, whoever asks gets an error.
import { getRandomValues } from "expo-crypto";

globalThis.crypto ??= {} as Crypto;
globalThis.crypto.getRandomValues ??= getRandomValues as Crypto["getRandomValues"];
