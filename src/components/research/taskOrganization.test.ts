import { afterEach, expect, it, vi } from "vitest";
import { groupTasks, readTaskOrganization, taskGroupKey, taskTitle, type OrganizableTask, type TaskOrganization } from "./taskOrganization";
afterEach(() => vi.unstubAllGlobals());
const task = (id: string, instrument = "CN:SZ:002463"): OrganizableTask => ({ id, instrument, name: "同名", goal: id });
const empty: TaskOrganization = { tasks: {}, collapsed: {} };
it("groups stock identities across cards and separates equal names and lane IDs", () => {
  const tasks = [task("one"), task("two"), task("other", "CN:SH:002463"),
    { ...task("lane1", "TASK:LANE"), target: { kind: "lane" as const, lane: "one" } },
    { ...task("lane2", "TASK:LANE"), target: { kind: "lane" as const, lane: "two" } },
    { ...task("lane3", "TASK:LANE"), target: { kind: "lane" as const, lane: "one" } }];
  expect(groupTasks(tasks, empty, false).map(group => group.tasks.map(t => t.id))).toEqual([["one", "two"], ["other"], ["lane1", "lane3"], ["lane2"]]);
  expect(taskGroupKey(task("watch", "TASK:WATCHLIST"))).toBe("watchlist");
  expect(taskGroupKey(task("legacy1", "TASK:LANE"))).not.toBe(taskGroupKey(task("legacy2", "TASK:LANE")));
});
it("pins within the original group, separates archives and only changes the display title", () => {
  const tasks = [task("a"), task("b", "CN:SH:600519"), task("c", "CN:SH:600519"), task("d")];
  const organization = { ...empty, tasks: { c: { pinned: true, title: "新标题" }, d: { archived: true } } };
  expect(groupTasks(tasks, organization, false).map(group => group.tasks.map(t => t.id))).toEqual([["c", "b"], ["a"]]);
  expect(groupTasks(tasks, organization, true)[0].tasks.map(t => t.id)).toEqual(["d"]);
  expect(taskTitle(tasks[2], organization)).toBe("新标题");
  expect(tasks[2].goal).toBe("c");
  expect(tasks.map(t => t.id)).toEqual(["a", "b", "c", "d"]);
});
it("survives damaged or unavailable local storage and validates saved metadata", () => {
  vi.stubGlobal("localStorage", { getItem: () => "{" });
  expect(readTaskOrganization()).toEqual(empty);
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("unavailable"); } });
  expect(readTaskOrganization()).toEqual(empty);
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ tasks: { one: { title: 42, pinned: "true", archived: true }, two: null }, collapsed: { one: true, two: "true" } }) });
  expect(readTaskOrganization()).toEqual({ tasks: { one: { title: undefined, pinned: false, archived: true } }, collapsed: { one: true } });
});


it("prefers the manual title over the generated title and falls back to the question", () => {
  const research = { ...task("a"), goal: "原始研究问题" };
  expect(taskTitle(research, empty)).toBe("原始研究问题");
  const generated = { ...empty, tasks: { a: { generatedTitle: "生成标题" } } };
  expect(taskTitle(research, generated)).toBe("生成标题");
  const renamed = { ...empty, tasks: { a: { generatedTitle: "生成标题", title: "手动标题" } } };
  expect(taskTitle(research, renamed)).toBe("手动标题");
});
