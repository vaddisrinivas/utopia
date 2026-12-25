import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { giveFile } from "./browser";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell");

/** A file goes out the way a shared app does: the Share sheet on a phone; on the web the share sheet with the file, the Save dialog or a download (browser.ts). False: the person closed it (only the web says so). */
export async function sendFile(name: string, text: string, mime: string, title = name) {
  if (Platform.OS === "web") return (await giveFile(URL.createObjectURL(new Blob([text], { type: mime })), name, mime)) !== "cancelled";
  const file = new File(Paths.cache, name);
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: title });
  return true;
}

/** A file picker (the system's on a phone): the picked file's text, or null when nothing was picked. */
export async function pickText(types: string[]): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...types, "*/*"], copyToCacheDirectory: true });
  if (res.canceled) return null;
  return Platform.OS === "web" ? fetch(res.assets[0].uri).then((r) => r.text()) : new File(res.assets[0].uri).text();
}

/** The same for a binary file (an .apkg, a .fit): its bytes, or null when nothing was picked. */
export async function pickBytes(types: string[]): Promise<Uint8Array | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...types, "*/*"], copyToCacheDirectory: true });
  if (res.canceled) return null;
  return Platform.OS === "web" ? new Uint8Array((await fetch(res.assets[0].uri).then((r) => r.arrayBuffer())) as ArrayBuffer) : new File(res.assets[0].uri).bytes();
}
