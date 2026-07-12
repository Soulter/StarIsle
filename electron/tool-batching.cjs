async function executeToolCallsInReadOnlyBatches(toolCalls, readOnlyToolNames, execute) {
  const calls = Array.isArray(toolCalls) ? toolCalls : [];
  const results = [];
  let cursor = 0;

  while (cursor < calls.length) {
    const call = calls[cursor];
    const name = call?.function?.name || "";

    if (!readOnlyToolNames.has(name)) {
      results.push(await execute(call));
      cursor += 1;
      continue;
    }

    const batch = [];
    while (cursor < calls.length && readOnlyToolNames.has(calls[cursor]?.function?.name || "")) {
      batch.push(calls[cursor]);
      cursor += 1;
    }
    results.push(...await Promise.all(batch.map((item) => execute(item))));
  }

  return results;
}

module.exports = { executeToolCallsInReadOnlyBatches };
