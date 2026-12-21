import { Component, type ReactNode } from "react";
import { Text } from "react-native";
import { theme } from "@utopia/theme/theme";

/** A library that loads late (Skia, Rive, Moti) may be missing on a device: show `note` (or nothing) instead of failing the screen. */
export class Guard extends Component<{ note?: string; fallback?: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    const { note, fallback, children } = this.props;
    return this.state.failed ? fallback ?? (note ? <Text style={{ color: theme.color.muted }}>{note}</Text> : null) : children;
  }
}
