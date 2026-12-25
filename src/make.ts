// What makes the chosen tasks in NextTodo: which come, and the changes for `nt.apply`.

import type { Data, Folder, FolderId, PluginOp, TaskId } from "@nexttodo/plugin";
import { generateNKeysBetween } from "fractional-indexing";
import { type Item, type List, MAX_DESCRIPTION, MAX_NAME, type Step, cut } from "./plan.ts";

export interface Options {
  /** The lists to leave out. */
  without: Set<List>;
  /** Where the lists go; `null` for the root. */
  into: FolderId | null;
  /** Those done, too. */
  done: boolean;
  /** Steps as a check list in the description of their task, or as tasks to do before it. */
  steps: "lines" | "tasks";
  /** The files on tasks, too. */
  files: boolean;
}

export interface Chosen {
  item: Item;
  list: List;
}

/** What an import made: tasks and folders by the IDs of what they were there, and the tasks steps became. */
export type Made = {
  tasks: Record<string, TaskId>;
  steps: TaskId[];
  folders: Record<string, FolderId>;
};

/** The tasks of `lists` that come by `o`. */
export const chosen = (lists: List[], o: Options): Chosen[] =>
  lists.filter((l) => !o.without.has(l)).flatMap((list) => list.items.filter((i) => o.done || !i.doneAt).map((item) => ({ item, list })));

/** The steps of `item` that become tasks: of one that is done, they would still be to do. */
export const stepTasks = (item: Item, o: Options): Step[] => (o.steps === "tasks" && !item.doneAt ? item.steps : []);

/** The changes that make `picks`, as few as may be, and what they make: in the folders earlier imports made for their lists,
 * `known`, or ones of the same names in `data`. */
export function make(picks: Chosen[], o: Options, data: Data, known: Made["folders"]): { changes: PluginOp[][]; made: Made } {
  const made: Made = { tasks: {}, steps: [], folders: {} };
  const parts: PluginOp[][] = [];

  // Those right where the lists go, by name; `null` for a plugin's, which tasks can't go in. Those others share are not among
  // the user's own.
  const named = new Map(data.folders.filter((f) => f.parent_id === o.into && !others(data, f)).map((f) => [f.name, f.plugin ? null : f.id]));
  const ids = new Map<string, FolderId>();
  // Those imports made, this one too: each keeps the ones it uses, and undoing the last of them deletes them.
  const ours = new Set(Object.values(known));
  const folderOf = ({ id: list, name }: List): FolderId | null => {
    if (!name) return o.into;
    const there = ids.get(list);
    if (there) return there;
    let called = name;
    for (let n = 2; named.get(called) === null; n++) called = `${cut(name, MAX_NAME - 4)} ${n}`;
    const id = known[list] ?? named.get(called) ?? nt.id();
    if (!known[list] && !named.has(called)) {
      named.set(called, id);
      ours.add(id);
      parts.push([{ op: "folder.create", id, name: called, ...(o.into && { parent_id: o.into }) }]);
    }
    if (ours.has(id)) made.folders[list] = id;
    ids.set(list, id);
    return id;
  };
  const folders = new Map(picks.map((p) => [p, folderOf(p.list)]));

  // In order, above the others in a folder or, where the user has new ones go last, after them.
  const keys = new Map<FolderId | null, string[]>();
  for (const folder of new Set(folders.values())) {
    const there = data.tasks.filter((t) => t.folder_id === folder).map((t) => t.sort_key).sort();
    const ends = data.prefs?.new_tasks === "bottom" ? [there.at(-1), null] : [null, there[0]];
    const count = picks.filter((p) => folders.get(p) === folder).reduce((sum, p) => sum + 1 + stepTasks(p.item, o).length, 0);
    keys.set(folder, generateNKeysBetween(ends[0] ?? null, ends[1] ?? null, count));
  }

  for (const pick of picks) {
    const { item } = pick;
    const folder = folders.get(pick)!;
    const at = () => ({ sort_key: keys.get(folder)!.shift(), ...(folder && { folder_id: folder }) });
    const ended = (doneAt?: number) => doneAt && { done: true, done_at: Math.min(doneAt, Date.now()) };
    const id = nt.id();
    made.tasks[item.key] = id;
    const steps = stepTasks(item, o);
    const description = steps.length ? item.description : withSteps(item);
    parts.push([
      {
        op: "task.create",
        id,
        title: item.title,
        ...at(),
        ...(description && { description }),
        ...(item.due && { due: item.due }),
        ...(item.remindAt && { remind_at: [item.remindAt] }),
        ...(item.tags.length && { tags: item.tags }),
        ...(item.starred && { starred: true }),
        ...ended(item.doneAt),
      },
      ...steps.flatMap((s): PluginOp[] => {
        const step = nt.id();
        made.steps.push(step);
        return [
          { op: "task.create", id: step, title: s.title, ...at(), ...ended(s.doneAt) },
          { op: "dep.add", before: step, after: id },
        ];
      }),
    ]);
  }
  return { changes: batches(parts), made };
}

const listOf = (steps: Step[]) => steps.map((s) => `- [${s.doneAt ? "x" : " "}] ${s.title}`).join("\n");

/** Whether more is written on `item` than a description takes, its steps included where they go there. */
export const tooLong = (item: Item, o: Options) =>
  item.long || (!stepTasks(item, o).length && Array.from(`${item.description}\n\n${listOf(item.steps)}`.trim()).length > MAX_DESCRIPTION);

/** The description of `item` with its steps as a check list under it, within what a description takes. */
function withSteps({ description, steps }: Item): string {
  const list = listOf(steps);
  const above = cut(description, Math.max(0, MAX_DESCRIPTION - Array.from(list).length - 2));
  return cut([above, list].filter(Boolean).join("\n\n"), MAX_DESCRIPTION);
}

/** What `nt.apply` takes at once. */
const MAX_OPS = 1000;
const MAX_BYTES = 4 << 20;

/** `parts`, each ops that stay together, in as many changes as `nt.apply` takes them in. */
export function batches(parts: PluginOp[][]): PluginOp[][] {
  const out: PluginOp[][] = [];
  let size = Infinity;
  for (const ops of parts) {
    const bytes = new TextEncoder().encode(JSON.stringify(ops)).length;
    if (size + bytes > MAX_BYTES || out.at(-1)!.length + ops.length > MAX_OPS) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(...ops);
    size += bytes;
  }
  return out;
}

/** Whether folder `f` is someone else's, shared with the user. */
const others = (data: Data, f: Folder) => data.shares.some((s) => s.folder_id === f.id && s.owner !== data.user.id);

/** What undoing an import that made `made` takes: the folders it made with nothing in them but what it made, and its tasks
 * elsewhere. */
export function unmake(made: Made, data: Data): PluginOp[] {
  const [tasks, folders] = [new Set([...Object.values(made.tasks), ...made.steps]), new Set(Object.values(made.folders))];
  const goes = (f: Folder): boolean =>
    folders.has(f.id) && data.tasks.every((t) => t.folder_id !== f.id || tasks.has(t.id)) && data.folders.every((x) => x.parent_id !== f.id || goes(x));
  const going = new Set(data.folders.filter(goes).map((f) => f.id));
  return [
    ...data.tasks.filter((t) => tasks.has(t.id) && !going.has(t.folder_id!)).map((t) => ({ op: "task.delete" as const, id: t.id })),
    ...data.folders.filter((f) => going.has(f.id) && !going.has(f.parent_id!)).map((f) => ({ op: "folder.delete" as const, id: f.id })),
  ];
}
