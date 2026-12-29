// Installs the renderer catalog into core (ADR 0110): core imports no catalog; the composition root imports this from ./host (one import, so the composition root gains none).
import { setBaseCatalog } from "@utopia/core/baseCatalog";
import { utopiaRendererCatalog } from "@utopia/kit/catalog/utopiaCatalog";
import "../shellui/maps"; // says whose pictures a map may load

setBaseCatalog(utopiaRendererCatalog);
