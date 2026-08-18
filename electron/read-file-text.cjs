const DEFAULT_MAX_LOGICAL_LINE_CHARS = 1000;
const DEFAULT_MAX_LINES = 800;
const DEFAULT_MAX_OUTPUT_CHARS = 60000;

function safeSliceEnd(text, start, requestedEnd) {
  let end = Math.min(text.length, requestedEnd);

  if (
    end > start &&
    end < text.length &&
    /[\uD800-\uDBFF]/.test(text[end - 1]) &&
    /[\uDC00-\uDFFF]/.test(text[end])
  ) {
    end -= 1;
  }

  return end;
}

function splitTextIntoLogicalLines(raw, maxLineChars = DEFAULT_MAX_LOGICAL_LINE_CHARS) {
  const logicalLines = [];
  let splitLongLines = false;

  for (const physicalLine of String(raw ?? "").split("\n")) {
    if (physicalLine.length <= maxLineChars) {
      logicalLines.push(physicalLine);
      continue;
    }

    splitLongLines = true;
    let offset = 0;

    while (offset < physicalLine.length) {
      const end = safeSliceEnd(physicalLine, offset, offset + maxLineChars);
      logicalLines.push(physicalLine.slice(offset, end));
      offset = end;
    }
  }

  return { logicalLines, splitLongLines };
}

function readTextByLogicalLines(raw, {
  startLine = 1,
  endLine,
  maxLineChars = DEFAULT_MAX_LOGICAL_LINE_CHARS,
  maxLines = DEFAULT_MAX_LINES,
  maxOutputChars = DEFAULT_MAX_OUTPUT_CHARS
} = {}) {
  const { logicalLines, splitLongLines } = splitTextIntoLogicalLines(raw, maxLineChars);
  const totalLines = logicalLines.length;
  const start = Math.min(totalLines, Math.max(1, Number(startLine) || 1));
  const requestedEnd = Number(endLine) || totalLines;
  const maximumEnd = Math.min(totalLines, Math.max(start, requestedEnd), start + maxLines - 1);
  const selectedLines = [];
  let selectedLength = 0;

  for (let index = start - 1; index < maximumEnd; index += 1) {
    const line = logicalLines[index];
    const addedLength = line.length + (selectedLines.length > 0 ? 1 : 0);

    if (selectedLines.length > 0 && selectedLength + addedLength > maxOutputChars) {
      break;
    }

    selectedLines.push(line);
    selectedLength += addedLength;
  }

  const end = start + selectedLines.length - 1;
  const hasMore = end < totalLines;
  const segmentationNotice = splitLongLines
    ? ` Long source lines were split into read segments of at most ${maxLineChars.toLocaleString()} characters.`
    : "";
  const rangeNotice = hasMore
    ? `[Showing lines ${start}-${end} of ${totalLines}.${segmentationNotice} Output truncated; use start_line=${end + 1} to continue.]`
    : `[Showing lines ${start}-${end} of ${totalLines}.${segmentationNotice}]`;

  return {
    output: `${selectedLines.join("\n")}\n\n${rangeNotice}`,
    startLine: start,
    endLine: end,
    totalLines,
    hasMore,
    splitLongLines
  };
}

module.exports = {
  readTextByLogicalLines,
  splitTextIntoLogicalLines
};
