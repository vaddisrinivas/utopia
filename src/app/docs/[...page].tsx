import { useLocalSearchParams } from "expo-router";
import { Docs } from "../../shell/docs/Docs";

/** /docs/<slug> and /docs/reference/<slug>: one Help page (src/shell/docs). */
export default function DocsPage() {
  const { page } = useLocalSearchParams<{ page: string | string[] }>();
  return <Docs slug={(Array.isArray(page) ? page : [page ?? ""]).join("/")} />;
}
