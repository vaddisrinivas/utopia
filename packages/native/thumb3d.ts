// Model thumbnails on phones: not drawn. react-native-webgpu has no canvas that can be read back as a picture without being on screen, so Thumb3D shows its placeholder here.
import type { Scene } from "../../src/utopia/scene3d";

export const thumb = async (_key: string, _scene: Scene): Promise<string> => { throw new Error("Thumbnails aren't drawn on this device"); };
