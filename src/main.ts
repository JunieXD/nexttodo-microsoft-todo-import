// The page: sign in to Microsoft, see what is in To Do and how it comes in, import it, undo it; and the imports before, to
// undo (README.md#怎么用).

import type { Data, FolderId } from "@nexttodo/plugin";
import { download, files, givesFiles, read, signIn } from "./graph.ts";
import { textOf } from "./html.ts";
import { type Chosen, type Made, type Options, batches, chosen, make, stepTasks, tooLong, unmake } from "./make.ts";
import { type Item, type List, daysAfter, plan } from "./plan.ts";
import { say } from "./text.ts";
import "./style.css";

const page = document.querySelector<HTMLElement>("#page")!;

/** An import in `nt.storage`, by `import:<id>`: importing again skips the tasks still there, and undoing it deletes them. `into`,
 * where the lists went, is where the next one goes unless told otherwise. */
type Import = Made & { at: number; into: FolderId | null };
const IMPORT = "import:";

/** What `nt.storage` keeps of a plugin. */
const MAX_STORAGE = 1 << 20;
/** The largest file a task takes. */
const MAX_FILE = 20 << 20;

type Stage =
  | { at: "start" }
  /** The browser has the sign-in open. */
  | { at: "signing in" }
  | { at: "reading"; count: number }
  /** `busy` is what the import under way is doing. */
  | { at: "preview"; token: string; lists: List[]; busy?: string }
  /** `key` is the import to undo, if it made any tasks; `big` the files too large to come. */
  | { at: "done"; key?: string; count: number; files: number; big: string[] };
let stage: Stage = { at: "start" };
let options: Options;

function el(tag: string, attrs: Record<string, string | boolean> = {}, ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== false) e.setAttribute(k, v === true ? "" : v);
  e.append(...children);
  return e;
}
const slot = (name: string, ...children: (Node | string)[]) => el("span", { slot: name }, ...children);
const row = (text: string, sub?: string, ...rest: Node[]) => el("nt-row", {}, text, ...(sub ? [slot("sub", sub)] : []), ...rest);
const link = (text: string, sub: string | undefined, onClick: () => void, ...rest: Node[]) => {
  const r = el("nt-row", { clickable: true, chevron: true }, text, ...(sub ? [slot("sub", sub)] : []), ...rest);
  r.addEventListener("click", onClick);
  return r;
};
const button = (text: string, onClick: () => void, variant?: string) => {
  const b = el("nt-button", variant ? { variant } : {}, text);
  b.addEventListener("click", onClick);
  return b;
};
const actions = (...buttons: HTMLElement[]) => el("div", { class: "actions" }, ...buttons);

const go = (to: Stage) => {
  stage = to;
  void draw();
};

/** Runs what a tap starts, telling the user what went wrong; nothing while an import goes in. */
const run = (work: () => Promise<unknown> | void) => () => {
  if (stage.at === "preview" && stage.busy) return;
  void Promise.resolve(work()).catch(tell);
};
// `fetch` throws a `TypeError` where it can't connect, in words of the browser's.
const tell = (e: unknown) => nt.ui.toast(e instanceof TypeError ? say().offline : e instanceof Error ? e.message : String(e));

/** Drawn in turn: one started later wins over one still reading. */
let drawing = 0;
async function draw() {
  const turn = ++drawing;
  if (stage.at === "reading") return page.replaceChildren(...reading(stage.count));
  const [data, imports] = await Promise.all([nt.data(), readImports()]);
  if (turn !== drawing) return;
  page.replaceChildren(...(stage.at === "done" ? finished(stage) : stage.at === "preview" ? preview(stage, data, imports) : start(stage, data, imports)));
}

async function readImports(): Promise<Map<string, Import>> {
  const keys = (await nt.storage.keys()).filter((k) => k.startsWith(IMPORT));
  const found = await Promise.all(keys.map(async (k) => [k, (await nt.storage.get(k)) as Packed | undefined] as const));
  // One forgotten while they are read is gone, as an import does with those undone.
  return new Map(found.flatMap(([k, i]) => (i ? [[k, unpack(i)] as const] : [])));
}

/** To Do's IDs are long and start alike: `common` is that start, kept once. */
type Packed = Import & { common: string };
function pack(i: Import): Packed {
  const keys = Object.keys(i.tasks).sort();
  const [first, last] = [keys[0] ?? "", keys.at(-1) ?? ""];
  let n = 0;
  while (n < first.length - 1 && first[n] === last[n]) n++;
  return { ...i, common: first.slice(0, n), tasks: Object.fromEntries(Object.entries(i.tasks).map(([k, id]) => [k.slice(n), id])) };
}
const unpack = ({ common, tasks, ...rest }: Packed): Import => ({ ...rest, tasks: Object.fromEntries(Object.entries(tasks).map(([k, id]) => [common + k, id])) });

/** The tasks of import `i` still there. */
const left = (i: Made, data: Data) => {
  const ids = new Set([...Object.values(i.tasks), ...i.steps]);
  return data.tasks.filter((t) => ids.has(t.id)).length;
};

function reading(count: number) {
  const t = say();
  return [el("nt-card", {}, row(t.reading, t.read(count))), actions(button(t.cancel, cancel, "text"))];
}

function start(now: Stage, data: Data, imports: Map<string, Import>) {
  const t = say();
  const before = [...imports].filter(([, i]) => left(i, data)).sort(([, a], [, b]) => b.at - a.at);
  return [
    // Not turned off while the browser has it open: whether it was closed there isn't known here.
    el("nt-card", {}, link(t.signIn, now.at === "signing in" ? t.signingIn : t.signInSub, run(connect))),
    el("nt-card", { label: t.how }, ...t.steps.map((s, i) => row(`${i + 1}. ${s}`)), slot("note", t.leftOut)),
    ...(before.length ? [el("nt-card", { label: t.imported }, ...before.map(([key, i]) => importRow(key, i, left(i, data))))] : []),
  ];
}

function importRow(key: string, i: Import, count: number) {
  const t = say();
  const r = row("", t.count(count), slot("end", undoButton(key, count)));
  const d = new Date(i.at);
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-");
  void nt.format.date(day).then((date) => r.prepend(t.importedOn(date)));
  return r;
}

function undoButton(key: string, count: number) {
  const t = say();
  return button(
    t.undo,
    run(async () => {
      if (!(await nt.ui.confirm(t.undoAsk(count)))) return;
      const [data, imports] = await Promise.all([nt.data(), readImports()]);
      for (const change of batches(unmake(imports.get(key)!, data).map((op) => [op]))) await nt.apply(change);
      go({ at: "start" });
      await nt.ui.toast(t.undone);
    }),
    "text",
  );
}

/** The sign-in or reading under way: one started or cancelled since leaves it be. */
let connecting = 0;
function cancel() {
  connecting++;
  go({ at: "start" });
}
async function connect() {
  const mine = ++connecting;
  try {
    go({ at: "signing in" });
    const token = await signIn();
    if (mine !== connecting) return;
    if (!token) return go({ at: "start" });
    go({ at: "reading", count: 0 });
    const found = await read(token, (count) => mine === connecting && go({ at: "reading", count }));
    const given = (await givesFiles(token, found)) ? "given" : "withheld";
    const imports = await readImports();
    const { folders } = await nt.data();
    if (mine !== connecting) return;
    const lists = plan(found, Intl.DateTimeFormat().resolvedOptions().timeZone, Date.now(), say().untitled, textOf, given);
    const last = [...imports.values()].sort((a, b) => b.at - a.at)[0];
    const into = folders.find((f) => f.id === last?.into)?.id ?? null;
    options = { without: new Set(lists.filter((l) => l.mail)), into, done: true, steps: "lines", files: true };
    go({ at: "preview", token, lists });
  } catch (e) {
    if (mine !== connecting) return;
    // The lists still being read say no more.
    cancel();
    throw e;
  }
}

/** Of `ids`, those of `there`, the later ones winning. */
const kept = <T extends string>(ids: Record<string, T>[], there: { id: string }[]) => {
  const has = new Set(there.map((x) => x.id));
  return Object.fromEntries(ids.flatMap((x) => Object.entries(x).filter(([, id]) => has.has(id))));
};

/** What earlier imports made that is still there: every task, and the folders of those that went into `into`, too. */
function stillThere(imports: Map<string, Import>, data: Data, into: FolderId | null) {
  const made = [...imports.values()].sort((a, b) => a.at - b.at);
  return {
    tasks: kept(made.map((i) => i.tasks), data.tasks),
    folders: kept(made.filter((i) => i.into === into).map((i) => i.folders), data.folders),
  };
}

/** Those of `picks` whose files are to come: new, or imported before without them. */
function withFiles(picks: Chosen[], tasks: Made["tasks"], data: Data) {
  const has = new Set(data.attachments.map((a) => a.task_id));
  return options.files ? picks.filter((p) => p.item.files === "given" && !has.has(tasks[p.item.key])) : [];
}

function preview({ lists, busy }: Extract<Stage, { at: "preview" }>, data: Data, imports: Map<string, Import>) {
  const t = say();
  const o = options;
  const before = stillThere(imports, data, o.into);
  const picks = chosen(lists, o);
  const fresh = picks.filter((p) => !(p.item.key in before.tasks));
  const steps = fresh.reduce((sum, p) => sum + stepTasks(p.item, o).length, 0);
  const attached = withFiles(picks, before.tasks, data);
  const filesLeft = attached.filter((p) => !fresh.includes(p)).length;
  const said = (is: (i: Item) => boolean, text: (n: number) => string) => {
    const found = fresh.filter((p) => is(p.item)).map((p) => p.item.title);
    if (!found.length) return [];
    const titles = found.slice(0, 5).join(nt.context.language === "zh" ? "、" : ", ");
    return [row(text(found.length), found.length > 5 ? t.more(titles, found.length) : titles)];
  };
  const done = fresh.filter((p) => p.item.doneAt).length;
  const what = el(
    "nt-card",
    { label: "Microsoft To Do" },
    fresh.length ? row(t.toImport(fresh.length + steps), t.states(fresh.length - done, done, steps)) : row(t.nothing),
    ...(fresh.length < picks.length ? [row(t.skipped(picks.length - fresh.length))] : []),
    ...(filesLeft ? [row(t.filesLeft(filesLeft))] : []),
    ...said((i) => i.once, t.once),
    ...said((i) => i.lost, t.lost),
    ...said((i) => tooLong(i, o), t.long),
    ...said((i) => i.files === "withheld", t.withheld),
  );

  const chips = lists.map((l) => {
    const chip = el("nt-chip", { selected: !o.without.has(l) }, `${l.name || t.tasks} ${chosen([l], { ...o, without: new Set() }).length}`);
    chip.addEventListener(
      "click",
      run(() => {
        if (!o.without.delete(l)) o.without.add(l);
        void draw();
      }),
    );
    return chip;
  });

  const set = (to: Partial<Options>) => {
    Object.assign(o, to);
    void draw();
  };
  const place = link(
    t.into,
    undefined,
    run(async () => {
      const f = await nt.ui.pickFolder();
      if (f !== null) set({ into: f });
    }),
    slot("end", (o.into && data.folders.find((f) => f.id === o.into)?.name) || t.root),
  );
  const toRoot = el("nt-row", { clickable: true }, t.toRoot);
  toRoot.addEventListener("click", run(() => set({ into: null })));
  const turn = (key: "done" | "files", label: string, sub: string) => {
    const s = el("nt-switch", { slot: "end", checked: o[key] });
    s.addEventListener("change", () => set({ [key]: !o[key] }));
    return row(label, sub, s);
  };
  const items = lists.flatMap((l) => l.items);
  const some = { done: items.some((i) => i.doneAt), files: items.some((i) => i.files === "given"), steps: items.some((i) => i.steps.length && !i.doneAt) };
  const as = el("nt-select", { slot: "end", value: o.steps }, ...(["lines", "tasks"] as const).map((value) => el("option", { value }, value === "lines" ? t.asLines : t.asTasks)));
  as.addEventListener("change", () => set({ steps: (as as HTMLElement & { value: Options["steps"] }).value }));

  const no = button(t.cancel, run(cancel), "text");
  const yes = button(busy ?? (fresh.length ? t.toImport(fresh.length + steps) : t.bringFiles), run(importAll));
  if (busy) for (const b of [no, yes]) b.setAttribute("disabled", "");

  return [
    what,
    ...(lists.length > 1 ? [el("nt-card", { label: t.lists }, el("div", { class: "chips" }, ...chips))] : []),
    el("nt-card", {}, place, ...(o.into ? [toRoot] : []), slot("note", t.intoNote)),
    ...(some.done || some.files
      ? [el("nt-card", {}, ...(some.done ? [turn("done", t.done, t.doneSub)] : []), ...(some.files ? [turn("files", t.files, t.filesSub)] : []))]
      : []),
    ...(some.steps ? [el("nt-card", {}, row(t.stepsAs, undefined, as), slot("note", t.stepsNote))] : []),
    actions(no, ...(fresh.length || attached.length ? [yes] : [])),
  ];
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Repeats ending after so many times end on the day of the last, as NextTodo reckons it. */
async function endOnDays(items: Item[]) {
  for (const { due, times } of items) {
    if (!times || !due?.repeat) continue;
    const { every, unit } = due.repeat;
    const last = daysAfter(times.from, Math.min(times.count * every * { day: 1, week: 7, month: 31 }[unit], 36_500));
    const until = (await nt.dates.times({ date: times.from, repeat: due.repeat }, times.from, last))[times.count - 1];
    if (until > due.date) due.repeat.until = until;
    else delete due.repeat;
  }
}

/** Imports what there is to by now, by what is there: another page may have imported since this one was drawn. What is made is
 * kept first: a task not there after all, as its change failed, is imported again next time. */
async function importAll() {
  if (stage.at !== "preview") return;
  const { token, lists } = stage;
  const busy = (what: string) => go({ at: "preview", token, lists, busy: what });
  busy(say().importing);
  try {
    const [data, imports] = await Promise.all([nt.data(), readImports()]);
    const before = stillThere(imports, data, options.into);
    const picks = chosen(lists, options);
    const fresh = picks.filter((p) => !(p.item.key in before.tasks));
    const wanted = withFiles(picks, before.tasks, data);
    await endOnDays(fresh.map((p) => p.item));
    const { changes, made } = make(fresh, options, data, before.folders);
    let key: string | undefined;
    if (changes.length) {
      key = `${IMPORT}${nt.id()}`;
      // One with none of its tasks left is over: the folders it made are this one's, to know again and to undo.
      const over = [...imports].filter(([, i]) => !left(i, data) && (i.into === options.into || !Object.keys(kept([i.folders], data.folders)).length));
      const folders = { ...kept(over.map(([, i]) => i.folders), data.folders), ...made.folders };
      const all = new Map([...imports].filter(([k]) => !over.some(([o]) => o === k))).set(key, { at: Date.now(), into: options.into, ...made, folders });
      if ([...all].reduce((sum, [k, i]) => sum + bytes(JSON.stringify([k, pack(i)])), 0) > MAX_STORAGE) throw new Error(say().full);
      // Those over first: with them, a large one may be more than there is room for.
      for (const [k] of over) await nt.storage.remove(k);
      await nt.storage.set(key, pack(all.get(key)!));
      for (const change of changes) await nt.apply(change);
    }
    const { count, big } = await bringFiles(token, wanted, { ...before.tasks, ...made.tasks }, (n) => busy(say().bringing(n, wanted.length)));
    go({ at: "done", key, count: fresh.length + made.steps.length, files: count, big });
  } catch (e) {
    go({ at: "preview", token, lists });
    throw e;
  }
}

/** Adds the files of `picks` to what they became, `tasks`; `onTask` hears which is under way. How many came, and the names of
 * those too large to. */
async function bringFiles(token: string, picks: Chosen[], tasks: Made["tasks"], onTask: (n: number) => void) {
  const big: string[] = [];
  let count = 0;
  for (const [n, { item, list }] of picks.entries()) {
    onTask(n + 1);
    const found = await files(token, list.id, item.key);
    big.push(...found.filter((f) => f.size > MAX_FILE).map((f) => f.name));
    // All of a task's before the first is added: should one fail, it has none, and they come next time.
    const got: [string, Blob][] = [];
    for (const f of found) if (f.size <= MAX_FILE) got.push([f.name, await download(token, list.id, item.key, f)]);
    for (const [name, file] of got) await nt.files.attach(tasks[item.key], file, name);
    count += got.length;
  }
  return { count, big };
}

function finished({ key, count, files, big }: Extract<Stage, { at: "done" }>) {
  const t = say();
  return [
    el(
      "nt-card",
      {},
      ...(count ? [row(t.made(count), t.madeNote)] : []),
      ...(files ? [row(t.brought(files))] : []),
      ...(big.length ? [row(t.big(big.length), big.join(nt.context.language === "zh" ? "、" : ", "))] : []),
    ),
    actions(...(key ? [undoButton(key, count)] : []), button(t.finish, cancel)),
  ];
}

nt.on("data", () => void draw());
nt.on("context", () => void draw());
void draw();
