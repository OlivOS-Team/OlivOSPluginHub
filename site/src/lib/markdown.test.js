import test from "node:test";
import assert from "node:assert/strict";

import { parseInline, parseMarkdown } from "./markdown.js";

test("parseMarkdown handles headings, lists, code blocks and blockquotes", () => {
  const blocks = parseMarkdown(
    "# 标题\n\n- 第一项\n- **第二项**\n\n1. one\n2. two\n\n> 引用\n\n```\ncode\n```"
  );
  assert.equal(blocks[0].type, "heading");
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[0].text, "标题");
  assert.equal(blocks[1].type, "list");
  assert.equal(blocks[1].ordered, false);
  assert.deepEqual(blocks[1].items, ["第一项", "**第二项**"]);
  assert.equal(blocks[2].type, "list");
  assert.equal(blocks[2].ordered, true);
  assert.deepEqual(blocks[2].items, ["one", "two"]);
  assert.equal(blocks[3].type, "blockquote");
  assert.equal(blocks[4].type, "codeblock");
  assert.equal(blocks[4].value, "code");
});

test("parseInline handles emphasis, code spans, links and unsafe links", () => {
  const tokens = parseInline("**粗体** *斜体* `code` [链接](https://example.com) <https://example.org>");
  assert.equal(tokens[0].type, "strong");
  assert.equal(tokens[0].children[0].value, "粗体");
  const link = tokens.find((token) => token.type === "link");
  assert.equal(link.href, "https://example.com/");
  const autolink = tokens.filter((token) => token.type === "link")[1];
  assert.equal(autolink.href, "https://example.org/");

  const unsafe = parseInline("[bad](javascript:alert(1)) <script>tag</script>");
  assert.equal(unsafe.some((token) => token.type === "link"), false);
  assert.equal(
    unsafe.map((token) => (token.type === "text" ? token.value : "")).join(""),
    "[bad](javascript:alert(1)) <script>tag</script>"
  );
});

test("parseMarkdown treats raw HTML as text", () => {
  const blocks = parseMarkdown("<img src=x onerror=alert(1)>");
  assert.equal(blocks[0].type, "paragraph");
  assert.equal(blocks[0].text, "<img src=x onerror=alert(1)>");
});
