import type { ReactNode } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { page } from "@utopia/core/ui";
import { Caught } from "./Caught";

/** Every screen of the stack inside `Caught` (src/app/_layout.tsx, ADR 0201): one that throws says so in its own place, clear of the phone's clock; the bar, the navigation and every other screen go on. The report is told the kind of screen, never which app. Home is not caught here: when it fails, the last-resort screen comes with the way in that is frozen on this device (ADR 0076). */
export const screenCaught = ({ route, children }: { route: { name: string; params?: object }; children: ReactNode }) => route.name === "index" ? <>{children}</> : (
  <Caught at={route.name.split("/")[0]!} to={route.params} frame={(told) => <SafeAreaView edges={["top"]} style={page}>{told}</SafeAreaView>}>{children}</Caught>
);
