import { Redirect } from "expo-router";
import { SysScreen } from "../shell/sys";

// A developer screen (ADR 0079): only in builds made with EXPO_PUBLIC_UTOPIA_DEBUG=1; any other build sends it home.
export default process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" ? () => <SysScreen id="design" /> : () => <Redirect href="/" />;
