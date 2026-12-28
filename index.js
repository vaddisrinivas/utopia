// The app's entry: what must be in place before any module of the app loads, then expo-router.
import "./src/shell/random";
import "expo-router/entry";
import "./src/app/_layout"; // the router loads it only to draw a screen: woken in the background, Android has none, and the tasks it defines were missing
