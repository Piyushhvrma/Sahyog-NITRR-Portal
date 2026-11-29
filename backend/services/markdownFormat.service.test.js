const assert = require("node:assert/strict");
const { test } = require("node:test");

const { formatMarkdown } = require("./markdownFormat.service");

test("separates headings, bold titles and paragraphs that were glued together", () => {
  const input = [
    "### Important Topics",
    "Trees are hierarchical.",
    "**1. Trees**",
    "- Binary Tree",
    "**Exam Tip**",
    "Revise traversals.",
  ].join("\n");

  assert.equal(
    formatMarkdown(input),
    [
      "### Important Topics",
      "",
      "Trees are hierarchical.",
      "",
      "**1. Trees**",
      "",
      "- Binary Tree",
      "",
      "**Exam Tip**",
      "",
      "Revise traversals.",
    ].join("\n")
  );
});

test("starts lists on their own block so ordered lists do not merge into paragraphs", () => {
  assert.equal(
    formatMarkdown("Steps:\n2. Install\n3. Run\n  - nested"),
    "Steps:\n\n2. Install\n3. Run\n  - nested"
  );
});

test("repairs a table missing its delimiter row or with the wrong column count", () => {
  assert.equal(
    formatMarkdown("Comparison:\n| Stack | Queue |\n| LIFO | FIFO |\nDone."),
    "Comparison:\n\n| Stack | Queue |\n| --- | --- |\n| LIFO | FIFO |\n\nDone."
  );
  assert.equal(
    formatMarkdown("| A | B | C |\n|---|---|\n| 1 | 2 | 3 |"),
    "| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |"
  );
});

test("leaves fenced code untouched and closes an unterminated fence", () => {
  const code = "```python\ndef f():\n\n\n\n    return 1\n# not a heading\n| a | b |\n```";
  assert.equal(formatMarkdown(`Example:\n${code}\nAfter.`), `Example:\n\n${code}\n\nAfter.`);
  assert.equal(formatMarkdown("```js\nconst a = 1;"), "```js\nconst a = 1;\n```");
});

test("collapses extra blank lines, normalizes CRLF and keeps short replies unchanged", () => {
  assert.equal(formatMarkdown("Hi!\r\n\r\n\r\n\r\nHow can I help?"), "Hi!\n\nHow can I help?");
  assert.equal(formatMarkdown("Hello! I am doing well."), "Hello! I am doing well.");
  assert.equal(formatMarkdown("Text\n---\nMore"), "Text\n\n---\n\nMore");
  assert.equal(formatMarkdown(""), "");
});
