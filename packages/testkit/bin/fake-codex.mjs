#!/usr/bin/env node
// Stands in for `codex exec --json`: answers in the recorded event shape.
const prompt = process.argv.at(-1) ?? "";
const answer = prompt.includes("Verdict: APPROVE") ? "Looks right.\nVerdict: APPROVE" : "pong";
for (const event of [
  { type: "thread.started", thread_id: "fake-codex-thread" },
  { type: "turn.started" },
  { type: "item.completed", item: { id: "item_0", type: "agent_message", text: answer } },
  {
    type: "turn.completed",
    usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: 5 },
  },
])
  console.log(JSON.stringify(event));
