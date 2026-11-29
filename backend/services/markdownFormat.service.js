// Structural clean-up for model-generated Markdown before it reaches the chat renderer.
// It only inserts or removes line breaks and repairs table delimiter rows; it never rewrites
// words, and it leaves fenced code blocks untouched.

const FENCE = /^\s{0,3}(```|~~~)/;
const ATX_HEADING = /^\s{0,3}#{1,6}\s+\S/;
const BOLD_HEADING = /^\s{0,3}\*\*[^*\n]+\*\*:?\s*$/;
const LIST_ITEM = /^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+\S/;
const NESTED_LIST_ITEM = /^\s{2,}(?:[-*+]|\d{1,3}[.)])\s+\S/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_DELIMITER = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const HORIZONTAL_RULE = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;

function isBlank(line) {
  return line === undefined || line.trim() === "";
}

function tableCells(row) {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
}

function normalizeTable(rows) {
  const width = tableCells(rows[0]).length;
  const delimiter = `| ${Array(width).fill("---").join(" | ")} |`;
  const body = TABLE_DELIMITER.test(rows[1] || "") ? rows.slice(2) : rows.slice(1);
  return [rows[0].trim(), delimiter, ...body.map((row) => row.trim())];
}

function pushBlankLine(out) {
  if (out.length && !isBlank(out[out.length - 1])) {
    out.push("");
  }
}

function formatMarkdown(text) {
  if (typeof text !== "string" || !text) {
    return text;
  }

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let inFence = false;
  let fenceMarker = "";

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = line.match(FENCE);

    if (fence) {
      if (!inFence) {
        pushBlankLine(out);
        inFence = true;
        fenceMarker = fence[1];
        out.push(line);
        continue;
      }
      if (fence[1] === fenceMarker) {
        inFence = false;
        out.push(line);
        if (!isBlank(lines[index + 1])) {
          out.push("");
        }
        continue;
      }
    }

    if (inFence) {
      out.push(line);
      continue;
    }

    if (TABLE_ROW.test(line)) {
      const rows = [];
      while (index < lines.length && TABLE_ROW.test(lines[index])) {
        rows.push(lines[index]);
        index += 1;
      }
      index -= 1;
      pushBlankLine(out);
      out.push(...(rows.length > 1 ? normalizeTable(rows) : rows));
      if (!isBlank(lines[index + 1])) {
        out.push("");
      }
      continue;
    }

    const previous = out[out.length - 1];
    if (ATX_HEADING.test(line) || BOLD_HEADING.test(line) || HORIZONTAL_RULE.test(line)) {
      pushBlankLine(out);
      out.push(line.replace(/\s+$/, ""));
      if (!isBlank(lines[index + 1])) {
        out.push("");
      }
      continue;
    }

    // A list that directly follows a paragraph line needs a blank line, otherwise an
    // ordered list such as "2. ..." is glued onto the paragraph.
    if (
      LIST_ITEM.test(line) &&
      !NESTED_LIST_ITEM.test(line) &&
      !isBlank(previous) &&
      !LIST_ITEM.test(previous) &&
      !NESTED_LIST_ITEM.test(previous) &&
      !/^\s{2,}\S/.test(previous)
    ) {
      out.push("");
    }

    if (isBlank(line)) {
      // Collapse runs of blank lines outside code fences.
      pushBlankLine(out);
    } else {
      out.push(line);
    }
  }

  if (inFence) {
    out.push(fenceMarker);
  }

  return out.join("\n").trim();
}

module.exports = { formatMarkdown };
