// What the rest of the renderer needs of a form (the add/edit layout itself is packages/kit/components/form.tsx, ADR 0091).
import { createContext } from "react";
import { Text as RNText } from "react-native";
import { theme } from "@utopia/theme/theme";

/** True inside a form: labels are sentence case and fields fill the form's column (no per-field max width). */
export const InForm = createContext(false);
/** A form label: sentence case, the text colour, space to its field. */
export const FormLabel = ({ text }: { text: string }) => text ? <RNText style={{ color: theme.color.text, fontSize: theme.font.body - 1, fontWeight: "600" }}>{text}</RNText> : null;
