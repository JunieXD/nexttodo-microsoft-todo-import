// What the tasks of To Do become in NextTodo (README.md#怎么对应).

import type { Due } from "@nexttodo/plugin";
import type { TodoList, TodoTask, When } from "./graph.ts";
import { copyRepeat } from "./repeat.ts";

export interface Item {
  /** What it is known by, to import it once: its ID there. */
  key: string;
  title: string;
  description: string;
  /** When it was done; an open one has none. */
  doneAt?: number;
  tags: string[];
  starred: boolean;
  due?: Due;
  /** A reminder still to come, with no due date to go along with. */
  remindAt?: ReturnType<Clock>;
  /** Where its repeat ends after so many times: how many, from when on. */
  times?: { count: number; from: string };
  steps: Step[];
  /** With files: read from its list there, or withheld by Microsoft. */
  files?: "given" | "withheld";
  /** With more text than a description takes: only the first of it comes. */
  long: boolean;
  /** Repeating in a way NextTodo can't: only this time comes. */
  once: boolean;
  /** Repeating with a reminder that can't go along: only this time's comes. */
  lost: boolean;
}

export interface Step {
  title: string;
  doneAt?: number;
}

export interface List {
  id: string;
  /** Its name as NextTodo takes a folder's; "" for the one tasks go in without choosing any. */
  name: string;
  /** Of the mail flagged in Outlook, not made by the user in To Do. */
  mail: boolean;
  items: Item[];
}

/** As NextTodo takes them, `cut` to so many characters; reminders at most 30 days ahead. */
const MAX_TITLE = 200;
export const MAX_NAME = 100;
export const MAX_DESCRIPTION = 20_000;
const MAX_TAGS = 10;
const MAX_DAYS = 30;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What the clock says at an instant. */
type Clock = (at: number) => { date: string; time: string };

/** The lists, with what each task is made with at `now` on a device in time zone `zone`. `untitled` titles those without a title
 * or any text; `text` reads a note's HTML; `files` is what becomes of those with files. */
export function plan(lists: TodoList[], zone: string, now: number, untitled: string, text: (html: string) => string, files: Item["files"]): List[] {
  // Sweden writes them as `2026-10-15 08:00`.
  const format = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: zone });
  const clock: Clock = (at) => {
    const [date, time] = format.format(at).split(" ");
    return { date, time };
  };
  // To Do shows the one of flagged mail only to those who use it, and Graph gives it to all.
  const shown = lists.filter((l) => l.wellknownListName !== "flaggedEmails" || l.tasks.length);
  return shown.map((l) => ({
    id: l.id,
    name: l.wellknownListName === "defaultList" ? "" : cut(oneLine(l.displayName.replace(/\//g, "／")), MAX_NAME),
    mail: l.wellknownListName === "flaggedEmails",
    // New ones come first there.
    items: [...l.tasks].sort((a, b) => Date.parse(b.createdDateTime) - Date.parse(a.createdDateTime)).map((t) => ({ ...item(t, clock, now, untitled, text), ...(t.hasAttachments && { files }) })),
  }));
}

function item(t: TodoTask, clock: Clock, now: number, untitled: string, text: (html: string) => string): Item {
  const body = clean(t.body?.contentType === "html" ? text(t.body.content) : (t.body?.content ?? ""));
  const links = (t.linkedResources ?? []).filter((l) => /^https?:/.test(l.webUrl ?? "")).map((l) => `[${(oneLine(l.displayName ?? "") || l.webUrl!).replace(/[[\]\\]/g, "\\$&")}](<${l.webUrl!.replace(/[<>]/g, encodeURIComponent)}>)`);
  const said = oneLine(t.title) || oneLine(body.split("\n")[0]) || untitled;
  const title = cut(said, MAX_TITLE);
  // A title too long goes on there.
  const whole = [title === said ? "" : said, body, ...links].filter(Boolean).join("\n\n");
  const description = cut(whole, MAX_DESCRIPTION);
  const done = t.status === "completed";
  return {
    key: t.id,
    title,
    description,
    ...(done && { doneAt: doneAt(t, clock) }),
    tags: [...new Set((t.categories ?? []).map(tagOf).filter(Boolean))].slice(0, MAX_TAGS),
    starred: t.importance === "high",
    ...dates(t, done, clock, now),
    steps: [...(t.checklistItems ?? [])]
      .sort((a, b) => Date.parse(a.createdDateTime) - Date.parse(b.createdDateTime))
      .map((s) => ({ title: cut(oneLine(s.displayName), MAX_TITLE) || untitled, ...(s.isChecked && { doneAt: Date.parse(s.checkedDateTime ?? t.lastModifiedDateTime) }) })),
    long: description !== whole,
  };
}

/** The day it is due; for an open one, its reminder and repeat too. */
function dates(t: TodoTask, done: boolean, clock: Clock, now: number): Pick<Item, "due" | "remindAt" | "times" | "once" | "lost"> {
  const none = { once: false, lost: false };
  const date = t.dueDateTime ? dayOf(t.dueDateTime, clock) : undefined;
  if (done) return { ...none, ...(date && { due: { date } }) };

  // One with no due date has nothing to repeat from.
  const repeat = t.recurrence && (date ? copyRepeat(t.recurrence, date) : null);
  const again = repeat && !(repeat.until && repeat.until <= date!) ? repeat : undefined;
  const { type, numberOfOccurrences, startDate } = t.recurrence?.range ?? {};
  const at = t.isReminderOn && t.reminderDateTime ? timeOf(t.reminderDateTime, clock) : undefined;
  const days = at && date ? (Date.parse(date) - Date.parse(at.date)) / DAY : -1;
  const along = days >= 0 && days <= MAX_DAYS;
  return {
    ...(date && { due: { date, ...(at && along && { reminders: [{ days, time: at.time }] }), ...(again && { repeat: again }) } }),
    ...(at && !along && instant(t.reminderDateTime!) > now && { remindAt: at }),
    ...(again && type === "numbered" && { times: { count: numberOfOccurrences!, from: startDate! } }),
    once: repeat === null,
    lost: !!again && !!at && !along,
  };
}

/** When a done task was done. To Do keeps the day alone, as the midnight it starts with: the time is the last change's, where that
 * was on the same day, and else noon. */
function doneAt(t: TodoTask, clock: Clock): number {
  const changed = Date.parse(t.lastModifiedDateTime);
  if (!t.completedDateTime) return changed;
  const at = instant(t.completedDateTime);
  if (at % (HOUR / 4)) return at;
  return clock(changed).date === dayOf(t.completedDateTime, clock) ? changed : at + DAY / 2;
}

const instant = (w: When) => Date.parse(`${w.dateTime.slice(0, 19)}Z`);

/** The day that starts at `w`: with the nearest midnight here, as it was one where the day was chosen; at midnight in UTC, that
 * day, as set through the API. */
const dayOf = (w: When, clock: Clock) => (w.timeZone === "UTC" && instant(w) % DAY ? clock(instant(w) + DAY / 2).date : w.dateTime.slice(0, 10));

/** What the clock here says at `w`; one with a time zone of its own goes by that one's. */
const timeOf = (w: When, clock: Clock) => (w.timeZone === "UTC" ? clock(instant(w)) : { date: w.dateTime.slice(0, 10), time: w.dateTime.slice(11, 16) });

/** What NextTodo has no tag with: blanks and punctuation, but for `_` and `-`. */
const PUNCTUATION = /[\p{White_Space}\p{Cc}!-,./:-@[-^`{-~\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\u2010-\u2027\u00b7]+/gu;

/** A tag as NextTodo has one: without those, not of digits alone, at most 20 characters. */
function tagOf(name: string): string {
  const said = name.replace(PUNCTUATION, "-").replace(/^-+|-+$/g, "");
  return cut(/^\d+$/.test(said) ? `_${said}` : said, 20);
}

/** The date `days` after `date`. */
export const daysAfter = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
export const cut = (s: string, max: number) => Array.from(s).slice(0, max).join("").trim();
const oneLine = (s: string) => s.replace(CONTROL, "").replace(/\s+/g, " ").trim();
