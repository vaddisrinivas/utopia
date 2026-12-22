// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import home from "./fixtures/a2ui-home.json";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec, parseScreenFile } from "@utopia/a2ui";
import { AppPage } from "@utopia/core/AppView";
import { A2uiSurface } from "@utopia/core/Surface";
import { basicRendererCatalog } from "@utopia/kit/catalog/basicCatalog";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false })); // Home's widgets reach the device library, whose lock imports expo; its entry starts Metro's hot reload in a window

afterEach(cleanup);

const CATALOGS = [basicRendererCatalog];

function mount(messages: unknown, props: Partial<Parameters<typeof A2uiSurface>[0]> = {}) {
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  const errors = processor.process(messages);
  const onAction = vi.fn();
  const surfaceId = processor.surfaceIds()[0];
  render(<A2uiSurface processor={processor} surfaceId={surfaceId} catalogs={CATALOGS} onAction={onAction} {...props} />);
  return { processor, onAction, errors, surfaceId };
}

const surface = (components: unknown[], dataModel: Record<string, unknown> = {}) => [
  { version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel } },
];

describe("A2uiSurface", () => {
  it("renders the demo screen file, including template rows with @index", async () => {
    const { errors } = mount(parseScreenFile(home).messages);
    expect(errors).toEqual([]);
    expect(await screen.findByText("Good evening, Ada")).toBeTruthy(); // markdown loads on first use (PERF-A)
    expect(screen.getByText("Lentil soup")).toBeTruthy();
    expect(screen.getByText("#3")).toBeTruthy();
    expect(screen.getByText("360 kcal")).toBeTruthy();
  });

  it("dispatches a button event action with resolved context to the handler", () => {
    const { onAction } = mount(parseScreenFile(home).messages);
    fireEvent.click(screen.getByText("Save check-in"));
    expect(onAction).toHaveBeenCalledTimes(1);
    const [message, surf] = onAction.mock.calls[0];
    expect(surf.id).toBe("demo_home");
    expect(message.action).toMatchObject({
      name: "save_checkin",
      surfaceId: "demo_home",
      sourceComponentId: "save_button",
      userMessage: "Saved check-in for Ada",
      context: { name: "Ada", mood: ["calm"], energy: 6, share: false },
    });
  });

  it("two-way binds inputs and reacts to agent data updates", () => {
    const { processor } = mount(
      surface(
        [
          { id: "root", component: "Column", children: ["field", "echo"] },
          { id: "field", component: "TextField", label: "Name", value: { "@path": "/name" } },
          { id: "echo", component: "Text", text: { "@call": "formatString", args: { value: "Hi ${/name}" } } },
        ],
        { name: "Ada" },
      ),
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Grace" } });
    expect(processor.getSurface("s")!.data.name).toBe("Grace");
    expect(screen.getByText("Hi Grace")).toBeTruthy();
    act(() => void processor.process({ version: "1.0", updateDataModel: { surfaceId: "s", path: "/name", value: "Linus" } }));
    expect(screen.getByText("Hi Linus")).toBeTruthy();
  });

  it("disables a button whose @checks fail and shows input check messages", () => {
    const { onAction } = mount(
      surface(
        [
          { id: "root", component: "Column", children: ["field", "go"] },
          { id: "field", component: "TextField", label: "Email", value: { "@path": "/email" }, "@checks": [{ condition: { "@call": "email", args: { value: { "@path": "/email" } } } }] },
          { id: "go", component: "Button", child: "go_label", action: { event: { name: "go" } }, "@checks": [{ condition: { "@call": "email", args: { value: { "@path": "/email" } } } }] },
          { id: "go_label", component: "Text", text: "Go" },
        ],
        { email: "nope" },
      ),
    );
    expect(screen.getByText("Enter a valid email address")).toBeTruthy();
    fireEvent.click(screen.getByText("Go"));
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.co" } });
    fireEvent.click(screen.getByText("Go"));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("buffers until root exists and skips missing or cyclic children", () => {
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    processor.process([
      { version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID } },
      { version: "1.0", updateComponents: { surfaceId: "s", components: [{ id: "early", component: "Text", text: "early" }] } },
    ]);
    const { container } = render(<A2uiSurface processor={processor} surfaceId="s" catalogs={CATALOGS} />);
    expect(container.textContent).toBe("");
    act(() =>
      void processor.process({
        version: "1.0",
        updateComponents: {
          surfaceId: "s",
          components: [
            { id: "root", component: "Column", children: ["early", "ghost", "loop"] },
            { id: "loop", component: "Card", child: "root" },
          ],
        },
      }),
    );
    expect(container.textContent).toBe("early");
  });

  it("switches tabs and toggles checkbox / choice values", () => {
    const { processor } = mount(
      surface(
        [
          { id: "root", component: "Tabs", tabs: [{ title: "One", child: "one" }, { title: "Two", child: "two" }] },
          { id: "one", component: "CheckBox", label: "Agree", value: { "@path": "/ok" } },
          { id: "two", component: "ChoicePicker", variant: "multipleSelection", value: { "@path": "/tags" }, options: [{ label: "A", value: "a" }, { label: "B", value: "b" }] },
        ],
        { ok: false, tags: ["a"] },
      ),
    );
    fireEvent.click(screen.getByText("Agree"));
    expect(processor.getSurface("s")!.data.ok).toBe(true);
    fireEvent.click(screen.getByText("Two"));
    fireEvent.click(screen.getByText("B"));
    expect(processor.getSurface("s")!.data.tags).toEqual(["a", "b"]);
  });
});

describe("ChoicePicker menu style", () => {
  it("shows the picked option on one row and lists the options only when opened", () => {
    const { processor } = mount(
      surface(
        [{ id: "root", component: "ChoicePicker", displayStyle: "menu", variant: "mutuallyExclusive", label: "When", value: { "@path": "/w" }, options: [{ label: "At a time", value: "time" }, { label: "A place", value: "place" }] }],
        { w: ["time"] },
      ),
    );
    expect(screen.queryByText("A place")).toBeNull();
    fireEvent.click(screen.getByText("At a time"));
    fireEvent.click(screen.getByText("A place"));
    expect(processor.getSurface("s")!.data.w).toEqual(["place"]);
    expect(screen.queryByText("At a time")).toBeNull();
  });
});

describe("long lists on the app screen (AppPage)", () => {
  const items = (n: number) => surface(
    [
      { id: "root", component: "List", children: { componentId: "r", path: "/items" } },
      { id: "r", component: "Button", child: "t", action: { event: { name: "pick", context: { id: { "@path": "id" } } } } },
      { id: "t", component: "Text", text: { "@path": "name" } },
    ],
    { items: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, name: `Item ${i}` })) },
  );
  const inPage = (messages: unknown) => {
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] }), onAction = vi.fn();
    processor.process(messages);
    render(<AppPage><A2uiSurface processor={processor} surfaceId="s" catalogs={CATALOGS} onAction={onAction} /></AppPage>);
    return { onAction };
  };

  it("renders only the rows near the screen, each in its own item's scope", () => {
    const { onAction } = inPage(items(5000));
    const shown = screen.getAllByRole("button").length;
    expect(shown).toBeGreaterThan(10);
    expect(shown).toBeLessThanOrEqual(30);
    expect(screen.queryByText("Item 4999")).toBeNull();
    fireEvent.click(screen.getByText("Item 7"));
    expect(onAction.mock.calls[0][0].action.context).toEqual({ id: "i7" });
  });

  it("a focused row brings the next rows in, so Tab never jumps past the list", () => {
    inPage(items(5000));
    expect(screen.queryByText("Item 40")).toBeNull();
    act(() => screen.getByText("Item 25").closest<HTMLElement>('[role="button"]')!.focus());
    expect(screen.getByText("Item 40")).toBeTruthy();
  });

  it("short lists there, and lists anywhere else, render every row as before (at most 500)", () => {
    inPage(items(60));
    expect(screen.getAllByRole("button")).toHaveLength(60);
    cleanup();
    mount(items(5000));
    expect(screen.getAllByRole("button")).toHaveLength(500);
  });
});
