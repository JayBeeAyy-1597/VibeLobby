import test from "node:test";
import assert from "node:assert/strict";
import { appendIdea, ideaCounts, toggleIdea } from "../src/lib/brain.ts";
import {
  joinTranscript,
  mixToMono,
  recorderMime,
  voiceError,
  voiceModel,
} from "../src/lib/voice.ts";

test("appendIdea adds one checkbox line with author and UTC time", () => {
  const when = new Date("2026-12-27T09:30:00Z");
  const next = appendIdea("", "  Add   voice\nnotes ", "Aaron", when);
  assert.equal(next, "- [ ] Add voice notes (Aaron, 2026-12-27 09:30 UTC)\n");
  assert.equal(appendIdea(next, "   ", "Aaron", when), next);
  const two = appendIdea(next, "Second idea", "", when);
  assert.equal(ideaCounts(two).open, 2);
  assert.ok(two.startsWith(next.trimEnd()));
});

test("toggleIdea flips a checkbox and leaves other lines alone", () => {
  const doc = "# Brain\n- [ ] One\n- [x] Two\nplain line";
  const done = toggleIdea(doc, 1);
  assert.equal(done, "# Brain\n- [x] One\n- [x] Two\nplain line");
  assert.equal(toggleIdea(done, 2), "# Brain\n- [x] One\n- [ ] Two\nplain line");
  assert.equal(toggleIdea(done, 3), done);
  assert.deepEqual(ideaCounts(done), { open: 0, done: 2 });
});

test("joinTranscript adds one sensible space", () => {
  assert.equal(joinTranscript("", " hello  world "), "hello world");
  assert.equal(joinTranscript("Fix the test", "now please."), "Fix the test now please.");
  assert.equal(joinTranscript("Fix ", "the test"), "Fix the test");
  assert.equal(joinTranscript("Fix", "   "), "Fix");
});

test("voice helpers pick models, mime types and friendly errors", () => {
  assert.equal(voiceModel("best").repo, "onnx-community/whisper-small");
  assert.equal(voiceModel("balanced").repo, "onnx-community/whisper-base");
  assert.equal(recorderMime((t) => t === "audio/mp4"), "audio/mp4");
  assert.equal(recorderMime(() => false), "");
  assert.deepEqual(Array.from(mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])])), [0.5, 0.5]);
  assert.match(voiceError("NotAllowedError: Permission denied"), /Microphone access is blocked/);
  assert.match(voiceError("Failed to fetch"), /Could not download the voice model/);
});
