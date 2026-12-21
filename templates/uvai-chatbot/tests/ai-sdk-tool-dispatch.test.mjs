import assert from "node:assert/strict";
import { test } from "node:test";
import { generateText, streamText, tool } from "ai";
import { MockLanguageModelV4, convertArrayToReadableStream } from "ai/test";
import { z } from "zod";

// No inference, network, real tools or side effects. Exercise the actual SDK
// dispatch/approval machinery with locally supplied provider stream events.
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const finish = { type: "finish", usage, finishReason: { unified: "tool-calls", raw: undefined } };

test("repeated provider finish cannot dispatch one queued tool twice", async () => {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: "stream-start", warnings: [] },
        { type: "tool-call", toolCallId: "call-1", toolName: "increment", input: "{}" },
        finish,
        finish,
      ]),
    }),
  });
  const result = streamText({
    model,
    prompt: "fixture",
    tools: { increment: tool({ inputSchema: z.object({}), execute: async () => { calls++; return "done"; } }) },
  });
  let results = 0;
  for await (const part of result.fullStream) {
    assert.notEqual(part.type, "error");
    if (part.type === "tool-result") results++;
  }
  assert.equal(calls, 1);
  assert.equal(results, 1);
});

const approvalMessages = [
  { role: "assistant", content: [
    { type: "tool-call", toolCallId: "call_1", toolName: "increment", input: {} },
    { type: "tool-approval-request", approvalId: "app_1", toolCallId: "call_1" },
  ] },
  { role: "tool", content: [{ type: "tool-approval-response", approvalId: "app_1", approved: true }] },
];

for (const kind of ["generateText", "streamText"]) {
  test(`${kind}: pre-aborted approved continuation must not invoke tool or model`, async () => {
    let calls = 0;
    let modelCalls = 0;
    const controller = new AbortController();
    controller.abort();
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        modelCalls++;
        return { content: [{ type: "text", text: "unexpected" }], usage, warnings: [], finishReason: { unified: "stop", raw: undefined } };
      },
      doStream: async () => {
        modelCalls++;
        return { stream: convertArrayToReadableStream([{ type: "text-start", id: "1" }, { type: "text-delta", id: "1", delta: "unexpected" }, { type: "text-end", id: "1" }, { ...finish, finishReason: { unified: "stop", raw: undefined } }]) };
      },
    });
    const options = {
      model,
      messages: approvalMessages,
      tools: { increment: tool({ inputSchema: z.object({}), execute: async () => { calls++; return "done"; } }) },
      abortSignal: controller.signal,
    };
    const outcome = await (kind === "generateText" ? generateText(options) : streamText(options).text)
      .then(() => "completed", () => "rejected");
    assert.equal(calls, 0);
    assert.equal(modelCalls, 0);
    assert.equal(outcome, "rejected");
  });
}
