import test from "node:test";
import assert from "node:assert/strict";
import {
  renderPostContentHtml,
  renderPostTitleHtml,
  sanitizeInlineTitleHtml,
  sanitizePostHtml,
  stripHtmlToText,
} from "../lib/htmlSanitizer.js";

test("sanitizePostHtml preserves allowed Elementor editorial blocks and classes", () => {
  const input =
    '<h2 style="text-align: center;">Paris Runway</h2>' +
    '<p class="ed-dropcap">Opening silhouette in <strong>espresso wool</strong>.</p>' +
    '<blockquote class="ed-quote">“Quiet luxury.”</blockquote>' +
    '<div class="ed-callout"><div class="ed-callout-title">Note</div><div class="ed-callout-body">Cashmere</div></div>' +
    '<details class="ed-accordion" open><summary>Care</summary><p>Dry clean.</p></details>' +
    '<div class="ed-btn-wrap"><a href="https://example.com/look" class="ed-btn">Shop</a></div>';

  const out = sanitizePostHtml(input);
  assert.ok(out.includes('<h2 style="text-align: center;">Paris Runway</h2>'));
  assert.ok(out.includes('<p class="ed-dropcap">Opening silhouette in <strong>espresso wool</strong>.</p>'));
  assert.ok(out.includes('<blockquote class="ed-quote">'));
  assert.ok(out.includes('<div class="ed-callout">'));
  assert.ok(out.includes('<details class="ed-accordion" open>'));
  assert.ok(out.includes('rel="noopener noreferrer"'));
  assert.ok(out.includes('target="_blank"'));
});

test("sanitizePostHtml strips XSS vectors, event handlers, and unsafe URLs", () => {
  const xss =
    '<script>alert("xss")</script>' +
    '<iframe src="https://evil.example"></iframe>' +
    '<svg onload="alert(1)"><circle /></svg>' +
    '<p class="ed-dropcap evil-class" onclick="steal()" style="color:red;background:url(x)">Text</p>' +
    '<a href="javascript:alert(1)">Bad Link</a>' +
    '<img src="data:text/html,<script>alert(1)</script>" onerror="alert(1)" />';

  const out = sanitizePostHtml(xss);
  assert.ok(!out.includes("<script"));
  assert.ok(!out.includes("<iframe"));
  assert.ok(!out.includes("<svg"));
  assert.ok(!out.includes("onclick"));
  assert.ok(!out.includes("onerror"));
  assert.ok(!out.includes("javascript:"));
  assert.ok(!out.includes("evil-class"));
  assert.ok(!out.includes("color:red"));
  assert.ok(out.includes('<p class="ed-dropcap">Text</p>'));
  assert.ok(out.includes("<a>Bad Link</a>"));
});

test("stripHtmlToText extracts clean plain text for excerpts and empty checks", () => {
  const html = '<h2>Title</h2><p>First&nbsp;line<br>Second &amp; <strong>third</strong></p>';
  assert.equal(stripHtmlToText(html), "Title First line Second & third");
  assert.equal(stripHtmlToText("<p><br></p>   "), "");
});

test("renderPostContentHtml handles legacy plain text safely", () => {
  const legacy = "Line 1 <script>bad</script>\nLine 2\n\nPara 2";
  const rendered = renderPostContentHtml(legacy);
  assert.equal(rendered, "<p>Line 1 &lt;script&gt;bad&lt;/script&gt;<br>Line 2</p><p>Para 2</p>");
});

test("sanitizeInlineTitleHtml preserves inline formatting and strips XSS/block tags", () => {
  const input =
    '<strong>Bold</strong> <u>Underlined</u> <span class="ed-highlight">Highlight</span>' +
    '<div style="text-align: center;">Centered</div>' +
    '<script>alert(1)</script><h2 onclick="evil()">Heading</h2>';
  const out = sanitizeInlineTitleHtml(input);
  assert.ok(out.includes("<strong>Bold</strong>"));
  assert.ok(out.includes("<u>Underlined</u>"));
  assert.ok(out.includes('<span class="ed-highlight">Highlight</span>'));
  assert.ok(out.includes('<span style="display: block; text-align: center;">Centered</span>'));
  assert.ok(!out.includes("<script"));
  assert.ok(!out.includes("<h2"));
  assert.ok(!out.includes("onclick"));
});

test("renderPostTitleHtml escapes plain titles and renders formatted titles safely", () => {
  assert.equal(renderPostTitleHtml("A & B <script>"), "A &amp; B &lt;script&gt;");
  assert.equal(renderPostTitleHtml("<b>Paris</b> <u>Edit</u>"), "<b>Paris</b> <u>Edit</u>");
});
