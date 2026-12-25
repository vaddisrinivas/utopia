import { CAP_WHY } from "@utopia/capabilities";
import { w } from "@utopia/util/say";
/** What each permission lets an app do, in words (the consent screens and the app page before install). */
export const WHY: Record<string, string> = { ai: "Ask AI (uses your key)", share: "Share text", camera: "Camera & photos", location: "Your location", notify: "Reminders & notifications", web: "Open web links", motion: "Step count", microphone: "Microphone (dictation & voice notes)", contacts: "Pick a contact", calendar: "Add calendar events", biometrics: "Face ID / fingerprint lock", files: "Pick files and see your folder's files", nfc: "Read NFC tags", flows: "Run workflows between apps you opt in", sms: "Read the code in one text you approve (Android)", health: "Read health data you allow (sleep, heart rate, workouts…)", bluetooth: "Connect to Bluetooth devices you pick", paste: "Read what you copied", serial: "Talk to a USB serial device you pick", background: "Run its actions on a schedule in the background", ...CAP_WHY };
/** One permission in words, in the person's language. */
export const why = (p: string) => (WHY[p] ? w(WHY[p]) : p);
