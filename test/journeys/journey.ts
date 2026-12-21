// The journey format (docs/contributor/testing.md, Matrix): test/journeys/*.json, run by one interpreter per runner family (test/e2e/journeys.spec.ts for web).
// A run appends one RunRecord line to test-results/matrix/<column>.jsonl; the matrix generator reads those, a typed "covered" flag is never accepted.
export type Step =
  | { do: "open"; route: string }
  | { do: "tap"; role?: string; text: string }
  | { do: "scan"; url: string } // a camera has no place in a headless run: the code's URL goes through the deep-link route
  | { do: "type"; label: string; text: string }
  | { do: "expect"; text?: string; url?: string } // url is a regex source
  | { do: "assertNotice"; text: string }; // the runtime's "not supported here" notice

export type Journey = { id: string; rows: string[]; steps: Step[]; columns: string[] | Record<string, unknown>; twoDevice?: boolean };
export type RunRecord = { journey: string; column: string; commit: string; date: string; pass: boolean; "device-id": string };

/** The web column splits by viewport; every record is written under the split name and under `web`. */
export const WEB_COLUMNS = ["web-phone", "web-tablet", "web-desktop"] as const;
export type WebColumn = (typeof WEB_COLUMNS)[number];
export const VIEWPORTS: Record<WebColumn, { width: number; height: number }> = {
  "web-phone": { width: 390, height: 844 },
  "web-tablet": { width: 820, height: 1180 },
  "web-desktop": { width: 1200, height: 900 },
};
