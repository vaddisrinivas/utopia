// PERF1: zod ships 40 languages of error messages (300 KB); the app reads English only (metro.config.js points zod's locales index here).
export { default as en } from "../node_modules/zod/v4/locales/en.js";
