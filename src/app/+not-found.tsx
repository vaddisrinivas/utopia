import { Redirect, usePathname } from "expo-router";
import { SysScreen } from "../shell/sys";

/** Short links people type that name a settings section: `/requests` opens `/settings/requests`. */
export const ALIAS: Record<string, string> = { "/requests": "/settings/requests" };

export default () => {
  const to = ALIAS[usePathname()];
  return to ? <Redirect href={to as never} /> : <SysScreen id="notfound" />;
};
