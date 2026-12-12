/** Phones: ViroReact's own check for ARKit or ARCore (loads the library on first use). */
export const arSupported = () => import("@reactvision/react-viro").then((v) => v.isARSupportedOnDevice()).then((r) => r.isARSupported);
