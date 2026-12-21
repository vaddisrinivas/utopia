// An app removed from this device (device.ts `library.remove`): modules above the device layer register here to clean up after it (ADR 0097).
const hooks: ((id: string) => void)[] = [];
export const onRemoved = (f: (id: string) => void): void => void hooks.push(f);
export const emitRemoved = (id: string): void => hooks.forEach((f) => f(id));
