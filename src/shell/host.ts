// The renderer's host (ADR 0096): the shell modules it used to import, as one object; the composition root (src/app/_layout.tsx) imports this file first.
import { setHost } from "@utopia/core/host";
import { locale, lang, lh, track } from "./strings";
import { localize, nm, w } from "./strings/localize";
export const services = { w, nm, localize, lh, locale, track, lang };
setHost(services);
import "./catalogs"; // installs the renderer catalog into core (ADR 0110); after setHost so the catalogs it builds find the host
