import { SysScreen } from "../shell/sys";

// a sheet over the screen you were on: its form and place stay where they are
export default () => <SysScreen id="chat" options={{ presentation: "modal" }} />;
