// The one live activity layout (lock screen banner, Dynamic Island): a title, a line and a bar, from plain props. iOS only. Like the widgets, it may use only its props and @expo/ui.
import { HStack, ProgressView, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, padding } from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity, type LiveActivityFactory } from "expo-widgets";

type Props = { title: string; line: string; progress?: number };

const Layout = (p: Props) => {
  "widget";
  const bar = p.progress === undefined ? [] : [p.progress];
  return {
    banner: (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ all: 16 })]}>
        <Text modifiers={[font({ size: 16, weight: "semibold" }), lineLimit(1)]}>{p.title}</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle("#8e8e93"), lineLimit(2)]}>{p.line}</Text>
        {bar.map((v) => <ProgressView key="bar" value={v} />)}
      </VStack>
    ),
    compactLeading: <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{p.title}</Text>,
    compactTrailing: <Text modifiers={[font({ size: 12 })]}>{p.progress === undefined ? "" : `${Math.round(p.progress * 100)}%`}</Text>,
    minimal: <Text modifiers={[font({ size: 12 })]}>{p.title.slice(0, 2)}</Text>,
    expandedLeading: <HStack><Text modifiers={[font({ size: 15, weight: "semibold" }), lineLimit(1)]}>{p.title}</Text></HStack>,
    expandedBottom: <Text modifiers={[font({ size: 13 }), lineLimit(2)]}>{p.line}</Text>,
  };
};

let factory: LiveActivityFactory<Props> | null = null;
export const liveFactory = () => (factory ??= createLiveActivity<Props>("UtopiaLive", Layout));
