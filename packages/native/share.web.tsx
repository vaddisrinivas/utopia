import { router } from "expo-router";
import { useEffect, type ReactNode } from "react";

type Launch = { files: { getFile(): Promise<globalThis.File> }[] };
declare global { var launchQueue: { setConsumer(f: (p: Launch) => void): void } | undefined }

/**
 * Text, links and files shared to the installed web app arrive on /share through the service worker (manifest share_target).
 * A file opened with Utopia (manifest file_handlers, installed Chromium desktop) comes here and goes to /share too, which installs an app file.
 */
export function ShareRoot({ children }: { children: ReactNode }) {
  useEffect(() => globalThis.launchQueue?.setConsumer(async ({ files }) => {
    const f = await files[0]?.getFile();
    if (f) router.push({ pathname: "/share", params: { file: URL.createObjectURL(f), name: f.name } });
  }), []);
  return <>{children}</>;
}
