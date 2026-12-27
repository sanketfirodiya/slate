import { STATUSES, type Issue } from "@/lib/domain/types";
import {
  clearFilters,
  DEFAULT_VIEW_STATE,
  getVisibleIssues,
  groupByStatus,
  hasActiveFilters,
  parseViewState,
  togglePriority,
  toggleStatus,
  viewStateHref,
  type ViewState,
} from "@/lib/domain/view-state";

const KEYS = ["KEY", "WEB"];
const parse = (query: string) =>
  parseViewState(new URLSearchParams(query), KEYS);
const state = (overrides: Partial<ViewState> = {}): ViewState => ({
  ...DEFAULT_VIEW_STATE,
  ...overrides,
});

function issue(
  projectKey: string,
  number: number,
  overrides: Partial<Issue> = {},
): Issue {
  return {
    id: `${projectKey}-${number}-id`,
    projectId: `${projectKey}-id`,
    projectKey,
    number,
    title: "Untitled",
    description: "",
    status: "backlog",
    priority: "none",
    labelIds: [],
    createdAt: `2026-12-${String(number).padStart(2, "0")}T00:00:00+00:00`,
    updatedAt: "2026-12-27T00:00:00+00:00",
    ...overrides,
  };
}

describe("URL state", () => {
  it("falls back to the defaults", () => {
    expect(parse("")).toEqual(DEFAULT_VIEW_STATE);
    expect(viewStateHref(state())).toBe("/issues");
  });

  it("reads every parameter", () => {
    expect(
      parse(
        "project=KEY&view=board&q=login&status=todo,done&priority=high&issue=KEY-12",
      ),
    ).toEqual({
      project: "KEY",
      view: "board",
      q: "login",
      statuses: ["todo", "done"],
      priorities: ["high"],
      issue: "KEY-12",
    });
  });

  it("ignores unknown values but keeps the known ones beside them", () => {
    expect(
      parse(
        "project=NOPE&view=grid&q=%20&status=doing,todo,&priority=p1&issue=12&x=1",
      ),
    ).toEqual(state({ statuses: ["todo"] }));
  });

  it.each(["KEY-0", "KEY-", "KEY-1x", "K-1", "KEY-12-3"])(
    "ignores malformed identifier %s",
    (identifier) => {
      expect(parse(`issue=${identifier}`).issue).toBeNull();
    },
  );

  it("keeps a well-formed identifier that may not exist", () => {
    expect(parse("issue=GONE-9").issue).toBe("GONE-9");
  });

  it("accepts keys and identifiers in lower case", () => {
    expect(parse("project=key&issue=key-12")).toEqual(
      state({ project: "KEY", issue: "KEY-12" }),
    );
  });

  it("removes duplicates and uses a fixed order", () => {
    expect(parse("status=done,todo,done").statuses).toEqual(["todo", "done"]);
  });

  it("writes readable URLs", () => {
    expect(
      viewStateHref(
        state({ project: "KEY", view: "board", statuses: ["todo", "done"] }),
      ),
    ).toBe("/issues?project=KEY&view=board&status=todo,done");
  });

  it.each(["a,b & c=d", "100% + #1?", "%2C", "émoji 🎉", "fix "])(
    "round-trips search text %j",
    (q) => {
      const original = state({
        project: "WEB",
        view: "board",
        q,
        statuses: ["backlog", "in_progress"],
        priorities: ["none", "urgent"],
        issue: "WEB-3",
      });
      const url = new URL(viewStateHref(original), "http://localhost");
      expect(parseViewState(url.searchParams, KEYS)).toEqual(original);
    },
  );
});

describe("changing filters", () => {
  it("adds and removes one value without changing the original", () => {
    const original = state({ statuses: ["done"] });
    const added = toggleStatus(original, "todo");
    expect(added.statuses).toEqual(["todo", "done"]);
    expect(toggleStatus(added, "done").statuses).toEqual(["todo"]);
    expect(original.statuses).toEqual(["done"]);
    expect(togglePriority(state(), "high").priorities).toEqual(["high"]);
  });

  it("clears search and filters but keeps project, view and issue", () => {
    const kept = {
      project: "KEY",
      view: "board",
      issue: "KEY-1",
    } as const;
    expect(
      clearFilters(
        state({ ...kept, q: "x", statuses: ["todo"], priorities: ["low"] }),
      ),
    ).toEqual(state(kept));
  });

  it("detects active filters", () => {
    expect(hasActiveFilters(state({ project: "KEY", q: "  " }))).toBe(false);
    expect(hasActiveFilters(state({ q: "x" }))).toBe(true);
    expect(hasActiveFilters(state({ statuses: ["todo"] }))).toBe(true);
    expect(hasActiveFilters(state({ priorities: ["none"] }))).toBe(true);
  });
});

describe("visible issues", () => {
  const issues = [
    issue("KEY", 1, { title: "Fix Login redirect", status: "todo" }),
    issue("KEY", 2, { title: "Write README", priority: "high" }),
    issue("KEY", 12, {
      title: "Login page",
      status: "todo",
      priority: "high",
      description: "secret-word",
    }),
    issue("WEB", 3, { title: "login copy", status: "done", priority: "low" }),
  ];
  const visible = (overrides: Partial<ViewState>) =>
    getVisibleIssues(issues, state(overrides)).map(
      ({ projectKey, number }) => `${projectKey}-${number}`,
    );

  it("shows everything, newest first, without reordering the input", () => {
    const before = [...issues];
    expect(visible({})).toEqual(["KEY-12", "WEB-3", "KEY-2", "KEY-1"]);
    expect(issues).toEqual(before);
  });

  it("searches titles and identifiers, ignoring case and outer spaces", () => {
    expect(visible({ q: " LOGIN " })).toEqual(["KEY-12", "WEB-3", "KEY-1"]);
    expect(visible({ q: "key-1" })).toEqual(["KEY-12", "KEY-1"]);
    expect(visible({ q: "web-3" })).toEqual(["WEB-3"]);
  });

  it("treats search text literally and does not search descriptions", () => {
    expect(visible({ q: ".*" })).toEqual([]);
    expect(visible({ q: "secret-word" })).toEqual([]);
  });

  it("applies each filter alone", () => {
    expect(visible({ project: "WEB" })).toEqual(["WEB-3"]);
    expect(visible({ statuses: ["todo"] })).toEqual(["KEY-12", "KEY-1"]);
    expect(visible({ priorities: ["high"] })).toEqual(["KEY-12", "KEY-2"]);
  });

  it("matches any value within a filter and every filter together", () => {
    expect(visible({ statuses: ["todo", "done"] })).toEqual([
      "KEY-12",
      "WEB-3",
      "KEY-1",
    ]);
    expect(
      visible({
        project: "KEY",
        q: "login",
        statuses: ["todo", "done"],
        priorities: ["high", "low"],
      }),
    ).toEqual(["KEY-12"]);
  });

  it("breaks creation-time ties by number, then ID", () => {
    const createdAt = "2026-12-01T00:00:00+00:00";
    const tied = [
      issue("WEB", 1, { createdAt }),
      issue("KEY", 1, { createdAt }),
      issue("KEY", 2, { createdAt }),
    ];
    const ids = ["KEY-2-id", "KEY-1-id", "WEB-1-id"];
    expect(getVisibleIssues(tied, state()).map(({ id }) => id)).toEqual(ids);
    expect(
      getVisibleIssues(tied.toReversed(), state()).map(({ id }) => id),
    ).toEqual(ids);
  });

  it("compares times rather than timestamp text", () => {
    const early = issue("KEY", 9, { createdAt: "2026-12-01T09:00:00+02:00" });
    const late = issue("KEY", 1, { createdAt: "2026-12-01T08:00:00.5Z" });
    expect(getVisibleIssues([early, late], state())).toEqual([late, early]);
  });

  it("groups the same issues into all four statuses for the board", () => {
    const list = getVisibleIssues(issues, state());
    const groups = groupByStatus(list);
    expect(Object.keys(groups)).toEqual([...STATUSES]);
    expect(groups.todo.map(({ number }) => number)).toEqual([12, 1]);
    expect(groups.in_progress).toEqual([]);
    expect(Object.values(groups).flat()).toHaveLength(list.length);
  });
});
