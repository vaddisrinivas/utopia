// The names of the one icon set (ADR 0053), without any React Native: tests and scripts read this too. packages/core/glyph.tsx draws them.
/** Names older apps, saved data and models use (Material, Ionicons, `mdi:` prefixes), each to its MDI name: read here, never written back. Tests keep app and shell files on the MDI names. */
export const GLYPH_ALIASES: Record<string, string> = {
  edit: "pencil-outline", add: "plus", settings: "cog-outline", "arrow-back": "arrow-left", "arrow-forward": "arrow-right", "arrow-upward": "arrow-up", mic: "microphone-outline", "qr-code-scanner": "qrcode-scan", "qr-code-2": "qrcode", remove: "minus",
  description: "file-document-outline", search: "magnify", "search-off": "magnify-close", "location-on": "map-marker-outline", place: "map-marker-outline", "sports-esports": "gamepad-variant-outline",
  "error-outline": "alert-circle-outline", error: "alert-circle", photo: "image-outline", "waving-hand": "hand-wave-outline", info: "information-outline", "help-outline": "help-circle-outline", "menu-book": "book-open-page-variant-outline",
  block: "cancel", "notifications-none": "bell-outline", notifications: "bell", "notifications-off": "bell-off-outline", "circle-notifications": "bell-circle-outline", campaign: "bullhorn-outline", "photo-camera": "camera-outline",
  videocam: "video-outline", "fiber-manual-record": "record", "volume-up": "volume-high", print: "printer", "picture-as-pdf": "file-pdf-box", explore: "compass-outline", "directions-walk": "walk", "directions-car": "car", directions: "directions-fork",
  event: "calendar-outline", favorite: "heart-outline", "favorite-border": "heart-outline", sms: "message-text-outline", password: "form-textbox-password", "ios-share": "export-variant", vibration: "vibrate", "wb-sunny": "white-balance-sunny",
  "battery-full": "battery", smartphone: "cellphone", language: "translate", "play-arrow": "play", "more-horiz": "dots-horizontal", warning: "alert-outline", "auto-awesome": "creation", "upload-file": "file-upload-outline",
  "add-circle-outline": "plus-circle-outline", public: "earth", "account-tree": "file-tree", "accessibility-new": "human", "account-balance-wallet": "wallet-outline",
  "add-to-home-screen": "cellphone-arrow-down", backup: "cloud-upload-outline", "check-box": "checkbox-marked-outline", checklist: "format-list-checks", "cloud-done": "cloud-check-outline", "edit-note": "note-edit-outline", extension: "puzzle-outline",
  "filter-1": "numeric-1-box-outline", "grid-view": "view-grid-outline", groups: "account-group-outline", "inventory-2": "package-variant-closed", "monitor-heart": "heart-pulse", person: "account-outline", "privacy-tip": "shield-account-outline",
  restaurant: "silverware-fork-knife", save: "content-save-outline", schedule: "clock-outline", style: "palette-swatch-outline", "table-chart": "table", "view-in-ar": "augmented-reality", "work-outline": "briefcase-outline",
  "star-off": "star-off-outline", "attach-file": "paperclip", call: "phone-outline", "favorite-off": "heart-outline", "more-vert": "dots-vertical", payment: "credit-card-outline", "shopping-cart": "cart-outline", visibility: "eye-outline", "visibility-off": "eye-off-outline", "volume-down": "volume-medium", "expand-less": "chevron-up", "expand-more": "chevron-down", "notifications-active": "bell-ring-outline", "radio-button-checked": "radiobox-marked", "radio-button-unchecked": "radiobox-blank",
};
/** A name as MDI spells it: an `mdi:` prefix dropped, camelCase made kebab (A2UI's standard names are camelCase: shoppingCart), an older name turned into its MDI name. Whether MDI has it is for the caller (the font's glyph map). */
export const canonical = (name: string): string => {
  const n = name.replace(/^mdi:/, "").replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
  return GLYPH_ALIASES[n] ?? n;
};
