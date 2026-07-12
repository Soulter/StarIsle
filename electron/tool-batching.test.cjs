const assert = require("node:assert/strict");
const test = require("node:test");
const { executeToolCallsInReadOnlyBatches } = require("./tool-batching.cjs");

test("runs consecutive read-only tools concurrently and keeps mutations as barriers", async () => {
  const events = [];
  let active = 0;
  let maxActive = 0;
  const calls = ["read-a", "read-b", "write", "read-c", "read-d"].map((name) => ({ function: { name } }));
  const results = await executeToolCallsInReadOnlyBatches(
    calls,
    new Set(["read-a", "read-b", "read-c", "read-d"]),
    async (call) => {
      const name = call.function.name;
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push(`start:${name}`);
      await new Promise((resolve) => setTimeout(resolve, name === "write" ? 1 : 5));
      events.push(`end:${name}`);
      active -= 1;
      return name;
    }
  );

  assert.deepEqual(results, ["read-a", "read-b", "write", "read-c", "read-d"]);
  assert.equal(maxActive, 2);
  assert.ok(events.indexOf("start:write") > events.indexOf("end:read-a"));
  assert.ok(events.indexOf("start:write") > events.indexOf("end:read-b"));
  assert.ok(events.indexOf("start:read-c") > events.indexOf("end:write"));
  assert.ok(events.indexOf("start:read-d") > events.indexOf("end:write"));
});
