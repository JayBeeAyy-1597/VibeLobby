import test from "node:test";
import assert from "node:assert/strict";
import {
  appendDecision,
  clip,
  decisionLine,
  MAX_ANSWER,
  replyText,
} from "../src/lib/challenges.ts";

test("replyText keeps the agent's plain text and drops tool noise", () => {
  const screen = [
    "⏺ Read(src/app.ts)",
    "  ⎿  Read 40 lines",
    "The failing test is in auth.ts.",
    "",
    "I added a guard and ran the suite: 31 pass.",
    "✻ Worked for 12s",
  ];
  assert.equal(
    replyText(screen),
    "The failing test is in auth.ts.\n\nI added a guard and ran the suite: 31 pass.",
  );
  assert.equal(replyText(["⏺ Bash(npm test)", "  ⎿  ok"]), "");
  assert.equal(replyText(["error: build failed"]), "error: build failed");
  assert.equal(replyText(["   ", ""]), "");
});

test("replyText strips PowerShell startup and the echoed prompt, and keeps paragraphs", () => {
  const prompt =
    '[Challenge from Beth]: "Why would I use this instead of Slack?" — Answer this challenge for my teammate. Your final reply is posted to the challenge as the answer they see when your turn finishes, so make the final message the answer itself: short, clear and human.';
  const screen = [
    "Windows PowerShell",
    "Copyright (C) Microsoft Corporation. All rights reserved.",
    "Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows",
    "",
    "PS C:\\work\\project> node fake-agent.mjs",
    prompt,
    "",
    "Slack is chat. VibeLobby puts your agent in the room.",
    "",
    "I checked the README: the comparison table is accurate.",
    "PS C:\\work\\project> ",
  ];
  assert.equal(
    replyText(screen, prompt),
    "Slack is chat. VibeLobby puts your agent in the room.\n\nI checked the README: the comparison table is accurate.",
  );
  assert.equal(
    replyText(["Hello there, this is the agent reply."], "Hi"),
    "Hello there, this is the agent reply.",
  );
});

test("replyText clips long replies to the answer limit", () => {
  const long = replyText(["word ".repeat(2000)]);
  assert.ok(long.length <= MAX_ANSWER);
  assert.ok(long.endsWith("(cut, see Agent Chat)"));
  assert.equal(clip("abcdef", 6), "abcdef");
  assert.equal(clip("abcdef", 3), "abc");
  const edge = clip("abcdefghij", 40);
  assert.equal(edge, "abcdefghij");
});

test("appendDecision writes one resolved brain line and never duplicates it", () => {
  const when = new Date("2026-12-27T09:30:00Z");
  const item = {
    author: " Aaron ",
    text: "Why  use  this\nover Slack?",
    answer: "Because Slack does not read the repo.",
  };
  assert.equal(
    decisionLine(item, when),
    "- [x] Challenge: Why use this over Slack? — Because Slack does not read the repo. (asked by Aaron, 2026-12-27 09:30 UTC)",
  );
  const doc = appendDecision("# Brain\n- [ ] Try a voice model", item, when);
  assert.ok(
    doc.startsWith(
      "# Brain\n- [ ] Try a voice model\n- [x] Challenge: Why use this over Slack? — Because Slack does not read the repo.",
    ),
  );
  assert.equal(appendDecision(doc, { ...item, answer: "A newer answer" }, when), doc);
  assert.equal(appendDecision(doc, { ...item, answer: "   " }, when), doc);
  assert.equal(appendDecision("", { ...item, answer: "  " }, when), "");
  assert.equal(decisionLine({ author: "", text: "Q?", answer: "A." }, when).includes("(asked by someone,"), true);
});
