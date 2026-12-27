import { fireEvent, render, screen } from "@testing-library/react";

import {
  ariaKeyShortcuts,
  matchShortcut,
  SHORTCUT_IDS,
  shortcutKeys,
  type ShortcutId,
} from "@/lib/shortcuts/shortcuts";
import {
  useShortcuts,
  type ShortcutHandlers,
} from "@/lib/shortcuts/use-shortcuts";

function setPlatform(platform: string) {
  Object.defineProperty(navigator, "platform", {
    value: platform,
    configurable: true,
  });
}

function press(init: Partial<KeyboardEventInit> & { key: string }) {
  return new KeyboardEvent("keydown", init);
}

afterEach(() => setPlatform(""));

describe("matchShortcut", () => {
  it.each<[string, ShortcutId]>([
    ["c", "create"],
    ["/", "search"],
    ["?", "help"],
    ["j", "next"],
    ["k", "previous"],
    ["Enter", "open"],
  ])("matches %s on either platform", (key, id) => {
    expect(matchShortcut(press({ key }), true)).toBe(id);
    expect(matchShortcut(press({ key }), false)).toBe(id);
  });

  it("uses Cmd on Apple platforms and Ctrl elsewhere, never both", () => {
    const cmd = press({ key: "k", metaKey: true });
    const ctrl = press({ key: "k", ctrlKey: true });
    const both = press({ key: "k", metaKey: true, ctrlKey: true });
    expect(matchShortcut(cmd, true)).toBe("palette");
    expect(matchShortcut(ctrl, true)).toBeNull();
    expect(matchShortcut(ctrl, false)).toBe("palette");
    expect(matchShortcut(cmd, false)).toBeNull();
    expect(matchShortcut(both, true)).toBeNull();
    expect(matchShortcut(both, false)).toBeNull();
  });

  it.each(["c", "/", "j", "?", "Enter"])(
    "ignores %s combined with Cmd, Ctrl or Alt",
    (key) => {
      for (const modifier of ["metaKey", "ctrlKey", "altKey"]) {
        const event = press({ key, [modifier]: true });
        expect(matchShortcut(event, true)).toBeNull();
        expect(matchShortcut(event, false)).toBeNull();
      }
    },
  );

  it("allows Shift for symbols and Caps Lock for letters", () => {
    expect(matchShortcut(press({ key: "?", shiftKey: true }), false)).toBe("help");
    expect(matchShortcut(press({ key: "/", shiftKey: true }), false)).toBe("search");
    expect(matchShortcut(press({ key: "C" }), false)).toBe("create");
    expect(matchShortcut(press({ key: "C", shiftKey: true }), false)).toBeNull();
    expect(
      matchShortcut(press({ key: "K", ctrlKey: true, shiftKey: true }), false),
    ).toBeNull();
  });

  it("repeats only J and K while held", () => {
    const repeating = SHORTCUT_IDS.filter((id) =>
      ["next", "previous"].includes(id),
    );
    expect(matchShortcut(press({ key: "j", repeat: true }), false)).toBe(repeating[0]);
    expect(matchShortcut(press({ key: "k", repeat: true }), false)).toBe(repeating[1]);
    expect(matchShortcut(press({ key: "c", repeat: true }), false)).toBeNull();
  });

  it("leaves Escape to the open layer", () => {
    expect(matchShortcut(press({ key: "Escape" }), false)).toBeNull();
  });
});

it("names the keys for each platform", () => {
  expect(shortcutKeys("palette", true)).toEqual(["⌘", "K"]);
  expect(shortcutKeys("palette", false)).toEqual(["Ctrl", "K"]);
  expect(shortcutKeys("close", false)).toEqual(["Esc"]);
  expect(ariaKeyShortcuts("palette", true)).toBe("Meta+K");
  expect(ariaKeyShortcuts("palette", false)).toBe("Control+K");
});

describe("useShortcuts", () => {
  function Harness({ handlers }: { handlers: ShortcutHandlers }) {
    useShortcuts(handlers);
    return (
      <>
        <input aria-label="input" />
        <textarea aria-label="textarea" />
        <div data-testid="editable" contentEditable suppressContentEditableWarning>
          <b data-testid="nested">text</b>
        </div>
        <button>button</button>
        <a href="#x">link</a>
        <h1 tabIndex={-1}>heading</h1>
      </>
    );
  }

  function setup() {
    const handlers = {
      palette: jest.fn(),
      create: jest.fn(),
      search: jest.fn(),
      help: jest.fn(),
      next: jest.fn(),
      previous: jest.fn(),
      open: jest.fn(),
    } satisfies ShortcutHandlers;
    const view = render(<Harness handlers={handlers} />);
    const total = () =>
      Object.values(handlers).reduce((n, fn) => n + fn.mock.calls.length, 0);
    return { handlers, total, ...view };
  }

  const singleKeys = ["c", "/", "j", "k", "?", "Enter"];

  it("ignores single keys in every kind of text field", () => {
    const { total } = setup();
    const fields = [
      screen.getByLabelText("input"),
      screen.getByLabelText("textarea"),
      screen.getByTestId("editable"),
      screen.getByTestId("nested"),
    ];
    for (const field of fields) {
      for (const key of singleKeys) {
        // fireEvent returns false when the default was prevented.
        expect(fireEvent.keyDown(field, { key })).toBe(true);
      }
    }
    expect(total()).toBe(0);
  });

  it.each([
    ["MacIntel", { metaKey: true }],
    ["Win32", { ctrlKey: true }],
    ["Linux x86_64", { ctrlKey: true }],
  ])("opens the palette from a text field on %s", (platform, modifier) => {
    setPlatform(platform);
    const { handlers } = setup();
    const input = screen.getByLabelText("input");
    expect(fireEvent.keyDown(input, { key: "k", ...modifier })).toBe(false);
    expect(handlers.palette).toHaveBeenCalledTimes(1);
  });

  it("ignores everything during IME composition", () => {
    const { total } = setup();
    for (const key of [...singleKeys, "k"]) {
      for (const ctrlKey of [false, true]) {
        fireEvent.keyDown(document.body, { key, ctrlKey, isComposing: true });
        fireEvent.keyDown(document.body, { key, ctrlKey, keyCode: 229 });
      }
    }
    expect(total()).toBe(0);
  });

  it("ignores events something else has handled", () => {
    const { total } = setup();
    const button = screen.getByRole("button");
    button.addEventListener("keydown", (event) => event.preventDefault());
    fireEvent.keyDown(button, { key: "c" });
    expect(total()).toBe(0);
  });

  it("leaves Enter to a focused button or link", () => {
    const { handlers } = setup();
    fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("link"), { key: "Enter" });
    expect(handlers.open).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("heading"), { key: "Enter" });
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(handlers.open).toHaveBeenCalledTimes(2);
  });

  it.each(["dialog", "alertdialog", "menu"])(
    "allows only the palette while a %s is open",
    (role) => {
      const { handlers, total } = setup();
      const layer = document.createElement("div");
      layer.setAttribute("role", role);
      layer.dataset.state = "open";
      document.body.append(layer);
      for (const key of singleKeys) fireEvent.keyDown(document.body, { key });
      expect(total()).toBe(0);
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
      expect(handlers.palette).toHaveBeenCalledTimes(1);

      layer.dataset.state = "closed";
      fireEvent.keyDown(document.body, { key: "c" });
      expect(handlers.create).toHaveBeenCalledTimes(1);
      layer.remove();
    },
  );

  it("prevents the browser default only when a handler acted", () => {
    const { handlers } = setup();
    expect(fireEvent.keyDown(document.body, { key: "/" })).toBe(false);
    handlers.search.mockReturnValue(false);
    expect(fireEvent.keyDown(document.body, { key: "/" })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "x" })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "Tab" })).toBe(true);
  });

  it("stops listening when unmounted", () => {
    const { total, unmount } = setup();
    unmount();
    fireEvent.keyDown(document.body, { key: "c" });
    expect(total()).toBe(0);
  });
});
