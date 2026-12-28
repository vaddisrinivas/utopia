// The renderer's host (ADR 0096): the shell modules it used to import, as one object; the composition root (src/app/_layout.tsx) imports this file first.
import { setHost } from "@utopia/core/host";
import { locale, lang, lh, track } from "./strings";
import { localize, nm, w } from "./strings/localize";
import { px } from "@utopia/theme/theme";
export const services = { w, nm, localize, lh: (n: number) => px(lh(n)) /* a line grows with its letters: a TV, a larger text size */, locale, track, lang };
setHost(services);
import "../parts"; // the optional parts say how they load (ADR 0208)
import "./catalogs"; // installs the renderer catalog into core (ADR 0110); after setHost so the catalogs it builds find the host
