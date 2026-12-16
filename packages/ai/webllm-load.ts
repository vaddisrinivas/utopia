// Phones use their own model (UtopiaVoice); WebLLM needs WebGPU in a browser (ADR 0065).
export const loadWebLLM = (): Promise<any> => Promise.reject(new Error("no WebLLM off the web"));
