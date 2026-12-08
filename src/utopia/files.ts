import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

/** A file goes out the way a shared app does: a download on the web, the Share sheet on a phone. */
export async function sendFile(name: string, text: string, mime: string, title = name) {
  if (Platform.OS === "web") return void Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: mime })), download: name }).click();
  const file = new File(Paths.cache, name);
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: title });
}

/** A file picker (the system's on a phone): the picked file's text, or null when nothing was picked. */
export async function pickText(types: string[]): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...types, "*/*"], copyToCacheDirectory: true });
  if (res.canceled) return null;
  return Platform.OS === "web" ? fetch(res.assets[0].uri).then((r) => r.text()) : new File(res.assets[0].uri).text();
}
