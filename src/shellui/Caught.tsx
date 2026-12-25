import { Redirect, router } from "expo-router";
import { Component, type ComponentType, type ReactNode } from "react";
import { Btn, H, Muted, Row } from "@utopia/core/ui";
import { record } from "@utopia/device/crash";
import { t } from "../shell/strings";

/** A section that throws says so inside its own page: the header stays (below the clock and the notch, with its way back), and any other page is drawn as ever. */
class Caught extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { void record(error); }
  render() {
    const { error } = this.state;
    return !error ? this.props.children : (
      <>
        <H>{t("error.title")}</H>
        <Muted>{error.message}</Muted>
        <Row>
          <Btn label={t("error.retry")} kind="primary" onPress={() => this.setState({ error: undefined })} />
          <Btn label={t("nav.home")} kind="ghost" onPress={() => router.replace("/")} />
        </Row>
      </>
    );
  }
}

/** A section's page inside `Caught`. */
export function caught<P extends object>(Section: ComponentType<P>, props: P) { return <Caught><Section {...props} /></Caught>; }
/** The way on from a section with nothing to show here. */
export const elsewhere = (href: string) => <Redirect href={href as never} />;
