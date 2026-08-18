const assert = require("node:assert/strict");
const test = require("node:test");
const { readTextByLogicalLines, splitTextIntoLogicalLines } = require("./read-file-text.cjs");

test("splits one oversized physical line into addressable logical lines", () => {
  const source = "a".repeat(2500);
  const { logicalLines, splitLongLines } = splitTextIntoLogicalLines(source, 1000);

  assert.equal(splitLongLines, true);
  assert.deepEqual(logicalLines.map((line) => line.length), [1000, 1000, 500]);
  assert.equal(logicalLines.join(""), source);
});

test("continues oversized lines with start_line without losing characters", () => {
  const source = "a".repeat(2500);
  const first = readTextByLogicalLines(source, {
    maxLineChars: 1000,
    maxOutputChars: 1500
  });
  const second = readTextByLogicalLines(source, {
    startLine: first.endLine + 1,
    maxLineChars: 1000,
    maxOutputChars: 1600
  });

  assert.equal(first.endLine, 1);
  assert.match(first.output, /use start_line=2 to continue/);
  assert.equal(second.endLine, 3);
  assert.equal(
    `${first.output.split("\n\n[")[0]}${second.output.split("\n\n[")[0].replace("\n", "")}`,
    source
  );
});

test("does not split a surrogate pair at a logical line boundary", () => {
  const source = `${"a".repeat(999)}🚀b`;
  const { logicalLines } = splitTextIntoLogicalLines(source, 1000);

  assert.equal(logicalLines.join(""), source);
  assert.equal(logicalLines[0].endsWith("\ud83d"), false);
});

test("preserves ordinary physical lines", () => {
  const result = readTextByLogicalLines("alpha\nbeta\ngamma", { endLine: 2 });

  assert.equal(result.output, "alpha\nbeta\n\n[Showing lines 1-2 of 3. Output truncated; use start_line=3 to continue.]");
  assert.equal(result.splitLongLines, false);
});
