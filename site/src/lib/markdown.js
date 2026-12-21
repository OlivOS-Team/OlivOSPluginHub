function safeHref(value) {
  if (typeof value !== "string" || /[\u0000-\u001f]/.test(value)) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch (_error) {
    return "";
  }
}

export function parseInline(input) {
  const text = typeof input === "string" ? input : String(input || "");
  const tokens = [];
  let buffer = "";
  let i = 0;
  const flush = () => {
    if (buffer) {
      tokens.push({ type: "text", value: buffer });
      buffer = "";
    }
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!]/.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "\n") {
      flush();
      tokens.push({ type: "br" });
      i += 1;
      continue;
    }
    if (ch === "`") {
      const close = text.indexOf("`", i + 1);
      if (close !== -1) {
        flush();
        tokens.push({ type: "code", value: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }
    if (ch === "[") {
      const closeLabel = text.indexOf("]", i + 1);
      if (closeLabel !== -1 && text[closeLabel + 1] === "(") {
        const closeUrl = text.indexOf(")", closeLabel + 2);
        if (closeUrl !== -1) {
          const href = safeHref(text.slice(closeLabel + 2, closeUrl));
          if (href) {
            flush();
            tokens.push({
              type: "link",
              href,
              children: parseInline(text.slice(i + 1, closeLabel)),
            });
            i = closeUrl + 1;
            continue;
          }
        }
      }
    }
    if (ch === "<") {
      const close = text.indexOf(">", i + 1);
      if (close !== -1) {
        const href = safeHref(text.slice(i + 1, close));
        if (href) {
          flush();
          tokens.push({
            type: "link",
            href,
            children: [{ type: "text", value: text.slice(i + 1, close).trim() }],
          });
          i = close + 1;
          continue;
        }
      }
    }
    if ((ch === "*" && text[i + 1] === "*") || (ch === "_" && text[i + 1] === "_")) {
      const marker = `${ch}${ch}`;
      const close = text.indexOf(marker, i + 2);
      if (close > i + 2) {
        flush();
        tokens.push({
          type: "strong",
          children: parseInline(text.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      const close = text.indexOf(ch, i + 1);
      if (close > i + 1 && !/\s/.test(text[i + 1])) {
        flush();
        tokens.push({
          type: "em",
          children: parseInline(text.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
    }
    buffer += ch;
    i += 1;
  }
  flush();
  return tokens;
}

function isFence(line) {
  return /^\s*```/.test(line);
}

function isHeading(line) {
  return /^\s{0,3}#{1,6}\s+/.test(line);
}

function isBlockquote(line) {
  return /^\s{0,3}>\s?/.test(line);
}

function isHr(line) {
  return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
}

function isListItem(line) {
  return /^\s{0,3}(?:[-*+]|\d+[.)])\s+/.test(line);
}

export function parseMarkdown(input) {
  const raw = (typeof input === "string" ? input : String(input || "")).replace(/\r\n?/g, "\n");
  const lines = raw.split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (isFence(line)) {
      const lang = line.trim().slice(3).trim().replace(/[^\w-]/g, "");
      i += 1;
      const codeLines = [];
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "codeblock", lang, value: codeLines.join("\n") });
      continue;
    }
    if (isHr(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }
    if (isHeading(line)) {
      const match = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
      blocks.push({
        type: "heading",
        level: Math.min(6, Math.max(1, match ? match[1].length : 1)),
        text: match ? match[2] : line.trim(),
      });
      i += 1;
      continue;
    }
    if (isBlockquote(line)) {
      const quoteLines = [];
      while (i < lines.length && isBlockquote(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }
    if (isListItem(line)) {
      const ordered = /^\s{0,3}\d+[.)]\s+/.test(line);
      const items = [];
      const matcher = ordered
        ? /^\s{0,3}\d+[.)]\s+(.*)$/
        : /^\s{0,3}[-*+]\s+(.*)$/;
      while (i < lines.length) {
        const current = lines[i];
        if (!current.trim()) break;
        const match = current.match(matcher);
        if (match) {
          items.push(match[1]);
          i += 1;
        } else if (items.length && /^\s{2,}\S/.test(current)) {
          items[items.length - 1] += `\n${current.trim()}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim()) {
      const current = lines[i];
      if (
        paragraph.length &&
        (isFence(current) ||
          isHeading(current) ||
          isBlockquote(current) ||
          isHr(current) ||
          isListItem(current))
      ) {
        break;
      }
      paragraph.push(current);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }
  return blocks;
}
