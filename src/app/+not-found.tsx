import { Stack, router } from "expo-router";
import { View } from "react-native";
import { Btn, Empty, page } from "../renderer/ui";
import { w } from "../shell/strings/localize";

/** A link that leads nowhere (a mistyped address, an old bookmark, an app link from a newer Utopia): a way home, not the router's developer page with every route listed. */
export default function NotFound() {
  return (
    <View style={[page, { flex: 1, justifyContent: "center" }]}>
      <Stack.Screen options={{ title: w("Not found") }} />
      <Empty icon="search-off" title={w("That page doesn't exist")} note={w("The link may be mistyped or from a newer version of Utopia. Your apps and data are untouched.")}>
        <Btn label={w("Go to Home")} onPress={() => router.replace("/")} />
      </Empty>
    </View>
  );
}
