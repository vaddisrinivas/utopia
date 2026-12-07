// Native-only device modules for unit tests: calls are covered by the on-device checks (Settings → Phone features).
const no = async () => undefined;
export { no as activateKeepAwakeAsync, no as deactivateKeepAwake };
export default {};
