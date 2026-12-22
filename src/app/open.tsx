import { SysScreen } from "../shell/sys";

export default () => <SysScreen id="open" />;

/** `/doctor` (src/app/doctor.tsx) shares this file's shell import: why the last open, add or join was refused (system app `doctor`). */
export const Doctor = () => <SysScreen id="doctor" />;
