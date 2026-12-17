/**
 * Server-side HTML sanitizer & plain-text excerpt utilities for rich editorial posts.
 * Uses a strict allowlist of tags and attributes to prevent XSS while preserving
 * rich Elementor-style editorial formatting (headings, quotes, callouts, images, buttons, grids).
 */

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "code",
  "pre",
  "blockquote",
  "h2",
  "h3",
  "h4",
  "ul",
  "ol",
  "li",
  "hr",
  "a",
  "img",
  "figure",
  "figcaption",
  "div",
  "span",
  "details",
  "summary",
]);

const VOID_TAGS = new Set(["br", "hr", "img"]);

const ALLOWED_CLASSES = new Set([
  "ed-dropcap",
  "ed-lead",
  "ed-quote",
  "ed-callout",
  "ed-callout-title",
  "ed-callout-body",
  "ed-tip",
  "ed-btn-wrap",
  "ed-btn",
  "ed-grid-2",
  "ed-grid-col",
  "ed-figure",
  "ed-figcaption",
  "ed-divider",
  "ed-accordion",
  "ed-highlight",
]);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(raw, allowDataImage = false) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (val.startsWith("/") && !val.startsWith("//")) return val;
  if (val.startsWith("#")) return val;
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,[a-z0-9+/=]+$/i.test(val)) {
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
      return parsed.href;
    }
  } catch {
    return "";
  }
  return "";
}

function parseAttributes(attrString) {
  const attrs = {};
  const regex = /([a-zA-Z0-9-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = regex.exec(attrString)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = value;
  }
  return attrs;
}

function sanitizeClasses(rawClass) {
  if (!rawClass) return "";
  return rawClass
    .split(/\s+/)
    .filter((cls) => ALLOWED_CLASSES.has(cls))
    .join(" ");
}

function sanitizeAlignStyle(rawStyle) {
  if (!rawStyle) return "";
  const match = rawStyle.match(/text-align\s*:\s*(left|center|right|justify)/i);
  return match ? `text-align: ${match[1].toLowerCase()};` : "";
}

/**
 * Sanitizes rich HTML from the post editor using a strict tag & attribute allowlist.
 * Strips <script>, <style>, event handlers (on*), and unsafe URLs.
 */
export function sanitizePostHtml(rawHtml) {
  if (typeof rawHtml !== "string") return "";
  let input = rawHtml.trim();
  if (!input) return "";

  // Remove dangerous container tags and their entire contents
  input = input.replace(/<(script|style|iframe|object|embed|svg|math|form|input|textarea|button)[^>]*>[\s\S]*?<\/\1>/gi, "");
  input = input.replace(/<(script|style|iframe|object|embed|svg|math|form|input|textarea|button)[^>]*\/?>/gi, "");
  // Remove HTML comments
  input = input.replace(/<!--[\s\S]*?-->/g, "");

  return input.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }

    const isClosing = full.startsWith("</");
    if (isClosing) {
      return VOID_TAGS.has(tag) ? "" : `</${tag}>`;
    }

    const attrs = parseAttributes(rawAttrs || "");
    const outAttrs = [];

    const safeClass = sanitizeClasses(attrs.class);
    if (safeClass) outAttrs.push(`class="${escapeHtml(safeClass)}"`);

    const safeStyle = sanitizeAlignStyle(attrs.style);
    if (safeStyle) outAttrs.push(`style="${escapeHtml(safeStyle)}"`);

    if (tag === "a") {
      const href = sanitizeUrl(attrs.href, false);
      if (href) {
        outAttrs.push(`href="${escapeHtml(href)}"`);
        if (href.startsWith("http://") || href.startsWith("https://")) {
          outAttrs.push('target="_blank"');
          outAttrs.push('rel="noopener noreferrer"');
        }
      }
    } else if (tag === "img") {
      const src = sanitizeUrl(attrs.src, true);
      if (!src) return "";
      outAttrs.push(`src="${escapeHtml(src)}"`);
      outAttrs.push(`alt="${escapeHtml(attrs.alt || "Editorial image")}"`);
      outAttrs.push('loading="lazy"');
      outAttrs.push('referrerpolicy="no-referrer"');
    } else if (tag === "details" && "open" in attrs) {
      outAttrs.push("open");
    }

    const attrStr = outAttrs.length > 0 ? ` ${outAttrs.join(" ")}` : "";
    return `<${tag}${attrStr}>`;
  });
}

/**
 * Converts HTML (or plain text) into clean plain text for excerpts, word counts, and cards.
 */
export function stripHtmlToText(content) {
  if (typeof content !== "string") return "";
  return content
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|blockquote|figcaption|summary)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sanitizes rich inline HTML for post titles using a strict inline tag allowlist.
 * Preserves bold, italic, underline, strikethrough, highlight spans, links, and alignment,
 * while stripping block tags/scripts so titles stay safe inside <h1> / <a> elements.
 */
const ALLOWED_TITLE_TAGS = new Set(["strong", "b", "em", "i", "u", "s", "del", "span", "a", "br"]);

export function sanitizeInlineTitleHtml(rawHtml) {
  if (typeof rawHtml !== "string") return "";
  let input = rawHtml.trim();
  if (!input) return "";

  input = input.replace(/<(script|style|iframe|object|embed|svg|math|form|input|textarea|button)[^>]*>[\s\S]*?<\/\1>/gi, "");
  input = input.replace(/<(script|style|iframe|object|embed|svg|math|form|input|textarea|button)[^>]*\/?>/gi, "");
  input = input.replace(/<!--[\s\S]*?-->/g, "");

  return input.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    const isClosing = full.startsWith("</");

    // Convert browser-inserted block wrappers (div/p from justify*) into inline-safe spans
    if (tag === "div" || tag === "p") {
      if (isClosing) return "</span>";
      const attrs = parseAttributes(rawAttrs || "");
      const safeAlign = sanitizeAlignStyle(attrs.style);
      if (safeAlign) {
        return `<span style="display: block; ${escapeHtml(safeAlign)}">`;
      }
      return "<span>";
    }

    if (!ALLOWED_TITLE_TAGS.has(tag)) {
      return "";
    }

    if (isClosing) {
      return tag === "br" ? "" : `</${tag}>`;
    }

    if (tag === "br") return " ";

    const attrs = parseAttributes(rawAttrs || "");
    const outAttrs = [];

    if (tag === "span") {
      const safeClass = sanitizeClasses(attrs.class);
      if (safeClass) outAttrs.push(`class="${escapeHtml(safeClass)}"`);
      const safeStyle = sanitizeAlignStyle(attrs.style);
      if (safeStyle) outAttrs.push(`style="${escapeHtml(safeStyle)}"`);
    } else if (tag === "a") {
      const href = sanitizeUrl(attrs.href, false);
      if (href) {
        outAttrs.push(`href="${escapeHtml(href)}"`);
        if (href.startsWith("http://") || href.startsWith("https://")) {
          outAttrs.push('target="_blank"');
          outAttrs.push('rel="noopener noreferrer"');
        }
      }
    }

    const attrStr = outAttrs.length > 0 ? ` ${outAttrs.join(" ")}` : "";
    return `<${tag}${attrStr}>`;
  });
}

/**
 * Renders stored post title safely with inline formatting if present.
 */
export function renderPostTitleHtml(title) {
  if (typeof title !== "string") return "";
  const trimmed = title.trim();
  if (!trimmed) return "";

  const looksLikeHtml = /<(strong|b|em|i|u|s|del|span|a|div|p)\b[^>]*>/i.test(trimmed);
  if (looksLikeHtml) {
    return sanitizeInlineTitleHtml(trimmed);
  }
  return escapeHtml(trimmed);
}

/**
 * Renders stored post content safely:
 * - If content contains HTML tags, sanitizes and returns HTML.
 * - If content is legacy plain text, escapes HTML and preserves paragraphs/line breaks.
 */
export function renderPostContentHtml(content) {
  if (typeof content !== "string") return "";
  const trimmed = content.trim();
  if (!trimmed) return "";

  const looksLikeHtml = /<(p|h[2-4]|div|blockquote|ul|ol|figure|img|strong|em|br|hr|details)\b[^>]*>/i.test(trimmed);
  if (looksLikeHtml) {
    return sanitizePostHtml(trimmed);
  }

  return trimmed
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}
