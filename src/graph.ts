// Signing in to a Microsoft account and reading its To Do through Microsoft Graph.

import type { Recurrence } from "./repeat.ts";
import { say } from "./text.ts";

/** Of the app registered with Microsoft for this plugin (DEVELOPMENT.md#微软的应用). */
const CLIENT_ID = "eca76cb1-6863-4ef4-a095-abb6bbfd2375";
/** Personal accounts and those of a company or school alike. */
const SITE = "https://login.microsoftonline.com/common/oauth2/v2.0";
const LISTS = "https://graph.microsoft.com/v1.0/me/todo/lists";

export interface When {
  dateTime: string;
  timeZone: string;
}

export interface TodoTask {
  id: string;
  title: string;
  status: string;
  importance: string;
  createdDateTime: string;
  lastModifiedDateTime: string;
  body?: { content: string; contentType: string };
  categories?: string[];
  hasAttachments?: boolean;
  isReminderOn?: boolean;
  reminderDateTime?: When;
  dueDateTime?: When;
  completedDateTime?: When;
  recurrence?: Recurrence;
  checklistItems?: { id: string; displayName: string; isChecked: boolean; createdDateTime: string; checkedDateTime?: string }[];
  linkedResources?: { webUrl?: string; displayName?: string }[];
}

export interface TodoList {
  id: string;
  displayName: string;
  wellknownListName: string;
  tasks: TodoTask[];
}

/** Has the user sign in: a token to read their To Do with, good for an hour or so, `null` when they don't. It is kept nowhere. */
export async function signIn(): Promise<string | null> {
  if (!crypto.subtle) throw new Error(say().insecure);
  const verifier = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const ask = { client_id: CLIENT_ID, redirect_uri: nt.auth.redirect, scope: "Tasks.Read" };
  const pkce = { response_type: "code", code_challenge: challenge, code_challenge_method: "S256" };
  const back = await nt.auth.signIn(`${SITE}/authorize?${new URLSearchParams({ ...ask, ...pkce, prompt: "select_account" })}`);
  if (!back || back.error === "access_denied") return null;
  if (!back.code) throw new Error(say().refused(back.error_description ?? back.error));
  const res = await fetch(`${SITE}/token`, {
    method: "POST",
    body: new URLSearchParams({ ...ask, grant_type: "authorization_code", code: back.code, code_verifier: verifier }),
  });
  const answer = (await res.json()) as { access_token: string; error_description: string };
  if (!res.ok) throw new Error(say().refused(answer.error_description));
  return answer.access_token;
}

/** The lists with their tasks, `onRead` told how many tasks have come so far. */
export async function read(token: string, onRead: (count: number) => void): Promise<TodoList[]> {
  const lists = await pages<TodoList>(token, LISTS);
  const waiting = [...lists];
  let count = 0;
  // Microsoft takes four requests at a time for one mailbox.
  const reader = async () => {
    for (let list; (list = waiting.shift()); ) {
      const url = `${LISTS}/${encodeURIComponent(list.id)}/tasks?$top=100&$expand=checklistItems,linkedResources`;
      list.tasks = await pages<TodoTask>(token, url, (n) => onRead((count += n)));
    }
  };
  await Promise.all([reader(), reader(), reader(), reader()]);
  return lists;
}

/** A file on a task. */
export interface TodoFile {
  id: string;
  name: string;
  size: number;
}

const filesOf = (list: string, task: string) => `${LISTS}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(task)}/attachments`;

/** Whether Microsoft gives out the files on tasks (DEVELOPMENT.md#to-do-的接口): asked of the first task with some. */
export async function givesFiles(token: string, lists: TodoList[]): Promise<boolean> {
  for (const list of lists) {
    const task = list.tasks.find((t) => t.hasAttachments);
    if (!task) continue;
    const res = await fetch(filesOf(list.id, task.id), { headers: { Authorization: `Bearer ${token}` } });
    return res.status !== 401 && res.status !== 403;
  }
  return true;
}

export const files = (token: string, list: string, task: string) => pages<TodoFile>(token, filesOf(list, task));

export const download = async (token: string, list: string, task: string, file: TodoFile) =>
  (await get(token, `${filesOf(list, task)}/${encodeURIComponent(file.id)}/$value`)).blob();

async function pages<T>(token: string, url: string, onPage?: (count: number) => void): Promise<T[]> {
  const all: T[] = [];
  for (let next: string | undefined = url; next; ) {
    const page = (await (await get(token, next)).json()) as { value: T[]; "@odata.nextLink"?: string };
    all.push(...page.value);
    onPage?.(page.value.length);
    next = page["@odata.nextLink"];
  }
  return all;
}

/** Asks again later what Microsoft is too busy for, as it wants. */
async function get(token: string, url: string): Promise<Response> {
  for (let tries = 1; ; tries++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return res;
    if (res.status === 401) throw new Error(say().expired);
    if (![429, 503, 504].includes(res.status) || tries === 5) throw new Error(say().failed(res.status));
    await new Promise((done) => setTimeout(done, 1000 * (Number(res.headers.get("Retry-After")) || 2 ** tries)));
  }
}
