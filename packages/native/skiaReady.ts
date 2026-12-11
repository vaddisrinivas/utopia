/** Phones: Skia is native, ready at once. (The web's copy loads CanvasKit's wasm: skiaReady.web.ts.) */
export const skiaReady = (): Promise<void> => Promise.resolve();
