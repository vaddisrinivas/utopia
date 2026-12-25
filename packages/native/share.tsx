import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { useEffect, type ReactNode } from "react";
import { plainName } from "./ownFiles";

/** Something shared to Utopia from another app's Share menu goes to /share, which asks which of your apps keeps it. */
function Listen() {
  const { hasShareIntent, shareIntent: s, resetShareIntent } = useShareIntentContext();
  useEffect(() => {
    if (!hasShareIntent) return;
    const f = s.files?.[0];
    let file: string | undefined;
    if (f) { // the system cleans up shared files; keep our own copy
      const src = new File(f.path), dst = new File(Paths.document, `${Date.now().toString(36)}-${plainName(f.fileName ?? src.name)}`);
      src.copy(dst);
      file = dst.uri;
    }
    router.push({ pathname: "/share", params: { text: s.text ?? "", url: s.webUrl ?? "", file: file ?? "", name: s.meta?.title ?? f?.fileName ?? "" } });
    resetShareIntent();
  }, [hasShareIntent]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export const ShareRoot = ({ children }: { children: ReactNode }) => <ShareIntentProvider><Listen />{children}</ShareIntentProvider>;
