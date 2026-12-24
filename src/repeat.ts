// A recurrence of Microsoft Graph's as NextTodo has it (README.md#怎么对应).

import type { Repeat } from "@nexttodo/plugin";

export interface Recurrence {
  pattern: { type: string; interval: number; month: number; dayOfMonth: number; daysOfWeek?: string[]; firstDayOfWeek?: string; index?: string };
  range: { type: string; startDate: string; endDate?: string; numberOfOccurrences?: number };
}

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKS = ["first", "second", "third", "fourth", "last"];

/** The repeat of a task due on `date`; `null` where NextTodo has no such one: the first weekday of a month, say. */
export function copyRepeat({ pattern, range }: Recurrence, date: string): Repeat | null {
  const { interval, month, dayOfMonth } = pattern;
  const days = (pattern.daysOfWeek ?? []).map((d) => DAYS.indexOf(d) + 1).sort((a, b) => a - b);
  const until = range.type === "endDate" ? { until: range.endDate } : {};
  const repeat = (r: Pick<Repeat, "every" | "unit" | "days" | "nth">): Repeat | null => (r.every <= 365 ? { ...r, from: "due", ...until } : null);
  // Weeks of the month for one day of the week: for several, To Do takes the first of them all, NextTodo each one's.
  const weeks = () => (days.length === 1 ? { days, nth: [[1, 2, 3, 4, -1][WEEKS.indexOf(pattern.index!)]] } : null);
  // A yearly one is NextTodo's of twelve months, from the month it is due in.
  const inMonth = month === Number(date.slice(5, 7));

  switch (pattern.type) {
    case "daily":
      return repeat({ every: interval, unit: "day" });
    case "weekly": {
      // Every other week, days on both sides of the week's first are in two of NextTodo's weeks, from Monday on.
      const first = DAYS.indexOf(pattern.firstDayOfWeek ?? "sunday") + 1;
      if (!days.length || (interval > 1 && new Set(days.map((d) => d < first)).size > 1)) return null;
      return repeat({ every: interval, unit: "week", days });
    }
    case "absoluteMonthly":
      return repeat({ every: interval, unit: "month", days: [dayOfMonth] });
    case "relativeMonthly":
      return weeks() && repeat({ every: interval, unit: "month", ...weeks() });
    case "absoluteYearly":
      return inMonth ? repeat({ every: interval * 12, unit: "month", days: [dayOfMonth] }) : null;
    case "relativeYearly":
      return inMonth && weeks() ? repeat({ every: interval * 12, unit: "month", ...weeks() }) : null;
    default:
      return null;
  }
}
