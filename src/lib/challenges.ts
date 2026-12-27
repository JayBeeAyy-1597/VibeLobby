// Challenge helpers: turn an agent's finished turn into a clean answer for
// the room, and keep answered challenges in the Co-op Brain.
// No React or Tauri here so node --test can import this file directly.
import { visibleRows } from "./agentView.ts";

export const MAX_ANSWER = 4000;

/** Cut text to the relay's answer limit with a clear marker. */
export function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const note = "\n… (cut, see Agent Chat)";
  if (max <= note.length + 8) return text.slice(0, Math.max(0, max));
  return text.slice(0, max - note.length).trimEnd() + note;
}

/**
 * The agent's final reply from its terminal lines: plain text and errors,
 * without tool rows, spinners, terminal chrome or an echoed prompt. Empty when
 * the turn printed no text (so we never post tool noise as an answer).
 */
export function replyText(lines: string[], prompt = "", max = MAX_ANSWER): string {
  const full = prompt.replace(/\s+/g, " ").trim();
  // A prompt echo can be wrapped or trimmed; match the start of the prompt.
  const needle = full.length >= 40 ? full.slice(0, 48) : "";
  const out: string[] = [];
  for (const row of visibleRows(lines)) {
    if (row.kind === "text" || row.kind === "error") {
      const line = row.text.replace(/\s+$/, "");
      const flat = line.replace(/\s+/g, " ").trim();
      if (
        needle &&
        flat.length > 24 &&
        (flat.includes(needle) || needle.includes(flat.slice(0, 48)))
      )
        continue;
      out.push(line);
    } else if (row.kind === "blank" && out.length && out[out.length - 1] !== "") {
      out.push("");
    }
  }
  while (out.length && !out[out.length - 1]) out.pop();
  const text = out.join("\n").trim();
  if (!text) return "";
  return clip(text, max);
}

export type DecisionItem = { author: string; text: string; answer?: string };

/** One resolved checkbox line for the Co-op Brain, or "" without an answer. */
export function decisionLine(item: DecisionItem, when: Date = new Date()): string {
  const question = item.text.replace(/\s+/g, " ").trim().slice(0, 400);
  const answer = (item.answer ?? "").replace(/\s+/g, " ").trim().slice(0, 900);
  if (!question || !answer) return "";
  const who = item.author.replace(/\s+/g, " ").trim().slice(0, 64) || "someone";
  const stamp = when.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  return `- [x] Challenge: ${question} — ${answer} (asked by ${who}, ${stamp})`;
}

/** Append a challenge and its answer to the brain Markdown once. */
export function appendDecision(
  markdown: string,
  item: DecisionItem,
  when: Date = new Date(),
): string {
  const line = decisionLine(item, when);
  if (!line) return markdown;
  const question = item.text.replace(/\s+/g, " ").trim().slice(0, 400);
  const prefix = `- [x] Challenge: ${question} — `;
  const base = markdown.trimEnd();
  if (base.split(/\r?\n/).some((row) => row.trim().startsWith(prefix))) return markdown;
  return (base ? base + "\n" : "") + line + "\n";
}
