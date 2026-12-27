// Co-op Brain helpers: the shared brain is plain Markdown in `.agent-bus.md`
// at the repository root, so it lives with the code in git, GitHub or Drive.

const IDEA_LINE = /^\s*-\s\[[ xX]\]\s/;

/** Append one idea line to the brain Markdown. Empty input changes nothing. */
export function appendIdea(markdown: string, idea: string, author: string, when: Date = new Date()) {
  const text = idea.replace(/\s+/g, " ").trim().slice(0, 2000);
  if (!text) return markdown;
  const who = author.replace(/\s+/g, " ").trim().slice(0, 64) || "anon";
  const stamp = when.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const line = `- [ ] ${text} (${who}, ${stamp})`;
  const base = markdown.trimEnd();
  return (base ? base + "\n" : "") + line + "\n";
}

/** Count open and done ideas in the brain Markdown. */
export function ideaCounts(markdown: string) {
  let open = 0;
  let done = 0;
  for (const line of markdown.split(/\r?\n/)) {
    if (!IDEA_LINE.test(line)) continue;
    if (/^\s*-\s\[[xX]\]/.test(line)) done += 1;
    else open += 1;
  }
  return { open, done };
}

/** Flip an idea checkbox by line index; other lines stay unchanged. */
export function toggleIdea(markdown: string, lineIndex: number) {
  const lines = markdown.split(/\r?\n/);
  const line = lines[lineIndex];
  if (line === undefined || !IDEA_LINE.test(line)) return markdown;
  lines[lineIndex] = /^\s*-\s\[ \]/.test(line)
    ? line.replace(/^(\s*-\s\[) \]/, "$1x]")
    : line.replace(/^(\s*-\s\[)[xX]\]/, "$1 ]");
  return lines.join("\n");
}
