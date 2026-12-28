import { Redirect, router } from "expo-router";
import { Component, type ComponentType, type ReactNode } from "react";
import { Btn, H, Muted, Row } from "@utopia/core/ui";
import { record } from "@utopia/device/crash";
import { t } from "../shell/strings";
import { w } from "../shell/strings/localize";

/** A section that throws says so inside its own page: the header stays (below the clock and the notch, with its way back), and any other page is drawn as ever. */
export class Caught extends Component<{ children: ReactNode; at: string; to?: object; frame?: (told: ReactNode) => ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(was: { to?: object }) { if (this.state.error && was.to !== this.props.to) this.setState({ error: undefined }); } // another link, on the same screen
  componentDidCatch(error: Error) { void record(error); }
  render() {
    const { error } = this.state, { children, frame = (told) => told } = this.props;
    return !error ? children : frame(
      <>
        <H>{t("error.title")}</H>
        <Muted>{error.message}</Muted>
        <Row>
          <Btn label={t("error.retry")} kind="primary" onPress={() => this.setState({ error: undefined })} />
          <Btn label={t("nav.home")} kind="ghost" onPress={() => router.replace("/")} />
          <Btn label={w("Send this problem")} kind="ghost" onPress={() => router.push(`/settings/report?from=${this.props.at}` as never)} />
        </Row>
      </>,
    );
  }
}

/** A section's page inside `Caught`; `at` is its id, for the report. */
export function caught<P extends object>(Section: ComponentType<P>, props: P, at: string) { return <Caught at={at}><Section {...props} /></Caught>; }
/** The way on from a section with nothing to show here. */
export const elsewhere = (href: string) => <Redirect href={href as never} />;
