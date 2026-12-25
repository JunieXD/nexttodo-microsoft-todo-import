import assert from "node:assert/strict";
import { test } from "node:test";
import type { Data, PluginOp } from "@nexttodo/plugin";
import type { TodoList, TodoTask } from "../src/graph.ts";
import { type Options, chosen, make, tooLong, unmake } from "../src/make.ts";
import { plan } from "../src/plan.ts";
import { type Recurrence, copyRepeat } from "../src/repeat.ts";

let ids = 0;
Object.assign(globalThis, { nt: { id: () => `new ${++ids}` } });

let made = 0;
/** A task as Microsoft Graph gives one. */
const task = (t: Partial<TodoTask>): TodoTask => ({
  id: `id ${++made}`,
  title: "",
  status: "notStarted",
  importance: "normal",
  createdDateTime: `2026-12-0${(made % 9) + 1}T08:00:00Z`,
  lastModifiedDateTime: "2026-12-10T08:00:00Z",
  body: { content: "", contentType: "text" },
  categories: [],
  hasAttachments: false,
  isReminderOn: false,
  ...t,
});
const utc = (dateTime: string) => ({ dateTime: `${dateTime}:00.0000000`, timeZone: "UTC" });
const list = (displayName: string, tasks: TodoTask[], wellknownListName = "none"): TodoList => ({ id: `list ${displayName}`, displayName, wellknownListName, tasks });
const NOW = Date.parse("2026-12-20T00:00:00Z");
const planned = (lists: TodoList[], zone = "Asia/Shanghai") => plan(lists, zone, NOW, "（无标题）", (html) => html.replace(/<[^>]*>/g, ""), "given");
const only = (t: Partial<TodoTask>, zone?: string) => planned([list("家", [task(t)])], zone)[0].items[0];

const ALL: Options = { without: new Set(), into: null, done: true, steps: "lines", files: true };
const data = (d: Partial<Data> = {}) => ({ user: { id: "me" }, tasks: [], folders: [], shares: [], prefs: { new_tasks: "bottom" }, ...d }) as unknown as Data;
/** What an import makes, but for the keys its tasks are in order by. */
const ops = (lists: TodoList[], o: Partial<Options> = {}, d = data()) => {
  ids = 0;
  const options = { ...ALL, ...o };
  const { changes } = make(chosen(planned(lists), options), options, d, {});
  return changes.flat().map((op) => JSON.parse(JSON.stringify(op.op === "task.create" ? { ...op, sort_key: undefined } : op)) as PluginOp);
};

test("a due day is the one whose midnight Microsoft gives in UTC, wherever it was set", () => {
  const due = (at: string, zone: string) => only({ dueDateTime: utc(at) }, zone).due?.date;
  assert.equal(due("2026-12-24T16:00", "Asia/Shanghai"), "2026-12-25");
  assert.equal(due("2026-12-25T05:00", "America/New_York"), "2026-12-25");
  assert.equal(due("2026-12-24T11:00", "Pacific/Auckland"), "2026-12-25");
  // Set through the API, or on a journey a few hours away.
  assert.equal(due("2026-12-25T00:00", "Asia/Shanghai"), "2026-12-25");
  assert.equal(due("2026-12-25T00:00", "America/Los_Angeles"), "2026-12-25");
  assert.equal(due("2026-12-25T00:00", "Pacific/Auckland"), "2026-12-25");
  assert.equal(due("2026-12-24T16:00", "Asia/Tokyo"), "2026-12-25");
  assert.equal(only({ dueDateTime: { dateTime: "2026-12-25T00:00:00.0000000", timeZone: "Pacific Standard Time" } }).due?.date, "2026-12-25");
});

test("a reminder goes along with the due date where it can, and else rings at its own time", () => {
  const remind = (t: Partial<TodoTask>) => {
    const { due, remindAt, lost } = only({ isReminderOn: true, ...t });
    return { reminders: due?.reminders, remindAt, lost };
  };
  // 18:00 the day before, in Shanghai.
  assert.deepEqual(remind({ dueDateTime: utc("2026-12-24T16:00"), reminderDateTime: utc("2026-12-24T10:00") }), { reminders: [{ days: 1, time: "18:00" }], remindAt: undefined, lost: false });
  assert.deepEqual(remind({ reminderDateTime: utc("2026-12-24T10:00") }), { reminders: undefined, remindAt: { date: "2026-12-24", time: "18:00" }, lost: false });
  assert.deepEqual(remind({ dueDateTime: utc("2026-12-24T16:00"), reminderDateTime: utc("2026-12-27T01:00") }).remindAt, { date: "2026-12-27", time: "09:00" });
  // Of one that repeats, the later times don't have it.
  const daily: Recurrence = { pattern: { type: "daily", interval: 1, month: 0, dayOfMonth: 0 }, range: { type: "noEnd", startDate: "2026-12-25" } };
  assert.equal(remind({ dueDateTime: utc("2026-12-24T16:00"), reminderDateTime: utc("2026-12-27T01:00"), recurrence: daily }).lost, true);
  // Turned off, rung already, or done.
  assert.equal(remind({ isReminderOn: false, reminderDateTime: utc("2026-12-24T10:00") }).remindAt, undefined);
  assert.equal(remind({ reminderDateTime: utc("2026-12-19T10:00") }).remindAt, undefined);
  assert.equal(remind({ status: "completed", reminderDateTime: utc("2026-12-24T10:00") }).remindAt, undefined);
});

test("a repeat is copied, or left out where NextTodo has no such one", () => {
  const pattern = { interval: 1, month: 0, dayOfMonth: 0 };
  const copy = (p: Partial<Recurrence["pattern"]>, range: Partial<Recurrence["range"]> = {}) =>
    copyRepeat({ pattern: { ...pattern, type: "daily", ...p }, range: { type: "noEnd", startDate: "2026-12-25", endDate: "0001-01-01", ...range } }, "2026-12-25");
  assert.deepEqual(copy({ interval: 3 }), { every: 3, unit: "day", from: "due" });
  assert.deepEqual(copy({ type: "weekly", daysOfWeek: ["sunday", "tuesday"], firstDayOfWeek: "sunday" }), { every: 1, unit: "week", days: [2, 7], from: "due" });
  // Sunday starts the week there and ends it here: every other week, the two would part.
  assert.equal(copy({ type: "weekly", interval: 2, daysOfWeek: ["sunday", "tuesday"], firstDayOfWeek: "sunday" }), null);
  assert.deepEqual(copy({ type: "weekly", interval: 2, daysOfWeek: ["sunday", "tuesday"], firstDayOfWeek: "monday" })?.days, [2, 7]);
  assert.deepEqual(copy({ type: "absoluteMonthly", dayOfMonth: 31 }), { every: 1, unit: "month", days: [31], from: "due" });
  assert.deepEqual(copy({ type: "relativeMonthly", daysOfWeek: ["friday"], index: "last" }), { every: 1, unit: "month", days: [5], nth: [-1], from: "due" });
  // The first weekday of the month.
  assert.equal(copy({ type: "relativeMonthly", daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"], index: "first" }), null);
  assert.deepEqual(copy({ type: "absoluteYearly", interval: 2, month: 12, dayOfMonth: 25 }), { every: 24, unit: "month", days: [25], from: "due" });
  // Moved out of its month, it would come in the wrong one.
  assert.equal(copy({ type: "absoluteYearly", month: 1, dayOfMonth: 1 }), null);
  assert.deepEqual(copy({ type: "relativeYearly", month: 12, daysOfWeek: ["friday"], index: "fourth" }), { every: 12, unit: "month", days: [5], nth: [4], from: "due" });
  assert.equal(copy({}, { type: "endDate", endDate: "2027-01-31" })?.until, "2027-01-31");
  assert.equal(only({ dueDateTime: utc("2026-12-24T16:00"), recurrence: { pattern: { ...pattern, type: "lunar" }, range: { type: "noEnd", startDate: "2026-12-25" } } }).once, true);
  assert.equal(only({ recurrence: { pattern: { ...pattern, type: "daily" }, range: { type: "noEnd", startDate: "2026-12-25" } } }).once, true);
});

test("a done task keeps its day, and its time where it was last changed that day", () => {
  const done = (completed: string, changed: string) => new Date(only({ status: "completed", completedDateTime: utc(completed), lastModifiedDateTime: changed }).doneAt!).toISOString();
  assert.equal(done("2026-12-09T16:00", "2026-12-10T08:12:34Z"), "2026-12-10T08:12:34.000Z");
  // Changed days later: noon in Shanghai.
  assert.equal(done("2026-12-09T16:00", "2026-12-20T08:12:34Z"), "2026-12-10T04:00:00.000Z");
});

test("the note, links and steps go in the description, the rest in fields of their own", () => {
  const lists = [
    list("家/院子", [
      task({
        title: " 修\n水龙头 ",
        importance: "high",
        categories: ["Red category", "2026", "家"],
        body: { content: "先关总阀\r\n再拆", contentType: "text" },
        linkedResources: [{ webUrl: "https://outlook.live.com/owa/?ItemID=a>b", displayName: "Re: [通知] 停水" }, { webUrl: "javascript:alert(1)", displayName: "x" }],
        checklistItems: [
          { id: "2", displayName: "买密封圈", isChecked: false, createdDateTime: "2026-12-02T00:00:00Z" },
          { id: "1", displayName: "关总阀", isChecked: true, createdDateTime: "2026-12-01T00:00:00Z", checkedDateTime: "2026-12-03T01:02:03Z" },
        ],
      }),
    ]),
  ];
  const note = "先关总阀\n再拆\n\n[Re: \\[通知\\] 停水](<https://outlook.live.com/owa/?ItemID=a%3Eb>)";
  assert.deepEqual(ops(lists), [
    { op: "folder.create", id: "new 1", name: "家／院子" },
    { op: "task.create", id: "new 2", title: "修 水龙头", folder_id: "new 1", description: `${note}\n\n- [x] 关总阀\n- [ ] 买密封圈`, tags: ["Red-category", "_2026", "家"], starred: true },
  ]);
  assert.deepEqual(ops(lists, { steps: "tasks" }).slice(1), [
    { op: "task.create", id: "new 2", title: "修 水龙头", folder_id: "new 1", description: note, tags: ["Red-category", "_2026", "家"], starred: true },
    { op: "task.create", id: "new 3", title: "关总阀", folder_id: "new 1", done: true, done_at: Date.parse("2026-12-03T01:02:03Z") },
    { op: "dep.add", before: "new 3", after: "new 2" },
    { op: "task.create", id: "new 4", title: "买密封圈", folder_id: "new 1" },
    { op: "dep.add", before: "new 4", after: "new 2" },
  ]);
  // Steps left open in a done task aren't to do any more.
  lists[0].tasks[0].status = "completed";
  assert.equal(ops(lists, { steps: "tasks" }).length, 2);
});

test("texts too long are cut to what NextTodo takes, a title going on in the description", () => {
  const long = only({ title: "长".repeat(250), body: { content: "字".repeat(30_000), contentType: "text" } });
  assert.deepEqual([long.title.length, long.description.length, long.long], [200, 20_000, true]);
  assert(long.description.startsWith(`${"长".repeat(250)}\n\n字`));
  const steps = Array.from({ length: 100 }, (_, i) => ({ id: `${i}`, displayName: "步".repeat(90), isChecked: false, createdDateTime: "2026-12-01T00:00:00Z" }));
  const [, op] = ops([list("家", [task({ title: "x", body: { content: "字".repeat(30_000), contentType: "text" }, checklistItems: steps })])]);
  assert(op.op === "task.create" && op.description!.length <= 20_000 && op.description!.endsWith("步"));
  assert.deepEqual([only({ body: { content: "只有备注\n第二行", contentType: "text" } }).title, only({}).title], ["只有备注", "（无标题）"]);
});

test("lists go into folders of their names, the default one's tasks right where they go", () => {
  const lists = [list("任务", [task({ title: "取快递" })], "defaultList"), list("读书", [task({ title: "看完一本" })]), list("习惯", [task({ title: "跑步" })])];
  const folders = [
    { id: "books", name: "读书", parent_id: null },
    { id: "habits", name: "习惯", parent_id: null, plugin: { id: "x/y" } },
    { id: "inner", name: "读书", parent_id: "books" },
  ] as unknown as Data["folders"];
  const places = (o: Partial<Options>, d: Data) => ops(lists, o, d).flatMap((op) => (op.op === "folder.create" ? [`${op.parent_id ?? ""}/${op.name}`] : op.op === "task.create" ? [`${op.title} ${op.folder_id ?? ""}`] : []));
  assert.deepEqual(places({}, data({ folders })), ["/习惯 2", "取快递 ", "看完一本 books", "跑步 new 1"]);
  assert.deepEqual(places({ into: "books" as never }, data({ folders })), ["books/习惯", "取快递 books", "看完一本 inner", "跑步 new 1"]);
});

test("undoing deletes the folders an import made, but for those with something else in them by now", () => {
  const lists = planned([list("家", [task({ title: "a" })]), list("工作", [task({ title: "b", checklistItems: [{ id: "1", displayName: "c", isChecked: false, createdDateTime: "2026-12-01T00:00:00Z" }] })])]);
  const o: Options = { ...ALL, steps: "tasks" };
  const { changes, made } = make(chosen(lists, o), o, data(), {});
  const tasks = changes.flat().flatMap((op) => (op.op === "task.create" ? [{ id: op.id, folder_id: op.folder_id }] : []));
  const folders = Object.values(made.folders).map((id) => ({ id, parent_id: null }));
  const there = data({ tasks: [...tasks, { id: "own", folder_id: folders[1].id }], folders } as unknown as Partial<Data>);
  assert.deepEqual(unmake(made, there), [
    { op: "task.delete", id: made.tasks[lists[1].items[0].key] },
    { op: "task.delete", id: made.steps[0] },
    { op: "folder.delete", id: folders[0].id },
  ]);
});

test("the list of flagged mail comes only with something in it", () => {
  const names = (...lists: TodoList[]) => planned(lists).map((l) => l.name);
  assert.deepEqual(names(list("家", []), list("Flagged Emails", [], "flaggedEmails")), ["家"]);
  assert.deepEqual(names(list("Flagged Emails", [task({ title: "回信" })], "flaggedEmails")), ["Flagged Emails"]);
});

test("a folder of two imports goes with the last one undone, and one of the user's own stays", () => {
  const [first, second] = [list("家", [task({ title: "一" })]), list("家", [task({ title: "二" })])];
  const imported = (l: TodoList, d: Data, known = {}) => make(chosen(planned([l]), ALL), ALL, d, known).made;
  const one = imported(first, data());
  const folder = one.folders["list 家"];
  const two = imported(second, data(), one.folders);
  const there = (...made: (typeof one)[]) => data({ folders: [{ id: folder, parent_id: null }], tasks: made.flatMap((m) => Object.values(m.tasks)).map((id) => ({ id, folder_id: folder })) } as unknown as Partial<Data>);
  assert.deepEqual(unmake(one, there(one, two)), [{ op: "task.delete", id: Object.values(one.tasks)[0] }]);
  assert.deepEqual(unmake(two, there(two)), [{ op: "folder.delete", id: folder }]);
  // Another list of the same name goes into it as well.
  const other = imported({ ...second, id: "another" }, data({ folders: [{ id: folder, name: "家", parent_id: null }] } as unknown as Partial<Data>), one.folders);
  assert.deepEqual(unmake(other, there(other)), [{ op: "folder.delete", id: folder }]);
  const own = data({ folders: [{ id: "own", name: "家", parent_id: null }] } as unknown as Partial<Data>);
  assert.deepEqual(imported(list("家", [task({ title: "一" }), task({ title: "二" })]), own).folders, {});
});

test("a note too long with its steps is told, unless they become tasks", () => {
  const item = only({ title: "长", body: { content: "字".repeat(19_990), contentType: "text" }, checklistItems: [{ id: "1", displayName: "一个步骤", isChecked: false, createdDateTime: "2026-12-01T00:00:00Z" }] });
  assert.equal(tooLong(item, ALL), true);
  assert.equal(tooLong(item, { ...ALL, steps: "tasks" }), false);
});
