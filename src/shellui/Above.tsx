import { Modal } from "react-native";
import type { ReactNode } from "react";
/** Above everything on screen, open sheets and full-screen views too: a dialog of the system's, opened last. Back asks to leave. */
export const Above = ({ children, leave }: { children: ReactNode; leave: () => void }) => <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={leave}>{children}</Modal>;
