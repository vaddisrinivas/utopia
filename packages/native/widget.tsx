// The home-screen widget lives in widget.ios.tsx (Android: P18). Elsewhere there is none: @expo/ui's SwiftUI views must not load.
export const startWidget = () => () => undefined;
export const emptyWidgets = async () => undefined;
