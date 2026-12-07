import * as Linking from "expo-linking";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Muted } from "../renderer/ui";
import { fromLink, receive } from "../utopia/device";

/** `/open#z…`: a shared link carries the whole app (and maybe its data); nothing is fetched from anywhere. */
export default function Open() {
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      const url = Platform.OS === "web" ? globalThis.location.href : (await Linking.getInitialURL()) ?? "";
      try {
        setId(receive(fromLink(url)));
      } catch (e) {
        setError(/signed|publisher/.test((e as Error).message) ? (e as Error).message : "This link doesn't contain a valid Utopia app.");
      }
    })();
  }, []);
  if (id) return <Redirect href={{ pathname: "/app/[id]", params: { id } }} />;
  return <Muted>{error || "Opening…"}</Muted>;
}
