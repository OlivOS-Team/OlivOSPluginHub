import { useMemo } from "react";
import { parseInline, parseMarkdown } from "../lib/markdown.js";

function renderInline(tokens, keyPrefix = "i") {
  return tokens.map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    if (token.type === "br") return <br key={key} />;
    if (token.type === "code") return <code key={key}>{token.value}</code>;
    if (token.type === "strong") {
      return <strong key={key}>{renderInline(token.children, `${key}-s`)}</strong>;
    }
    if (token.type === "em") {
      return <em key={key}>{renderInline(token.children, `${key}-e`)}</em>;
    }
    if (token.type === "link") {
      return (
        <a key={key} href={token.href} target="_blank" rel="noopener noreferrer">
          {renderInline(token.children, `${key}-a`)}
        </a>
      );
    }
    return token.value;
  });
}

function renderBlock(block, index) {
  const key = `md-block-${index}`;
  if (block.type === "hr") return <hr key={key} />;
  if (block.type === "codeblock") {
    return (
      <pre key={key}>
        <code className={block.lang ? `language-${block.lang}` : undefined}>{block.value}</code>
      </pre>
    );
  }
  if (block.type === "heading") {
    const Tag = `h${block.level}`;
    return <Tag key={key}>{renderInline(parseInline(block.text), key)}</Tag>;
  }
  if (block.type === "blockquote") {
    return (
      <blockquote key={key}>
        {renderInline(parseInline(block.lines.join("\n")), key)}
      </blockquote>
    );
  }
  if (block.type === "list") {
    const Tag = block.ordered ? "ol" : "ul";
    return (
      <Tag key={key}>
        {block.items.map((item, itemIndex) => (
          <li key={`${key}-${itemIndex}`}>{renderInline(parseInline(item), `${key}-${itemIndex}`)}</li>
        ))}
      </Tag>
    );
  }
  return <p key={key}>{renderInline(parseInline(block.text), key)}</p>;
}

export default function Markdown({ text, className = "" }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  if (!blocks.length) return null;
  return <div className={`markdown-body${className ? ` ${className}` : ""}`}>{blocks.map(renderBlock)}</div>;
}
