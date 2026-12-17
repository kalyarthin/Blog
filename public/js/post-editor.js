document.addEventListener("DOMContentLoaded", () => {
  const form = document.querySelector("[data-post-studio-form]");
  const editor = document.getElementById("richEditorCanvas");
  const hiddenContent = document.getElementById("content");
  if (!form || !editor || !hiddenContent) return;

  const titleEditor = document.getElementById("titleEditor");
  const titleInput = document.getElementById("title");
  const subtitleInput = document.getElementById("subtitle");
  const categorySelect = document.getElementById("category");
  const visibilitySelect = document.getElementById("visibility");
  const readTimeInput = document.getElementById("readTime");
  const imageUrlInput = document.getElementById("imageUrl");
  const tagsHiddenInput = document.getElementById("tags");

  const statusPill = document.getElementById("studioDraftStatus");
  const metricsPill = document.getElementById("studioMetricsPill");
  const canvasReadBadge = document.getElementById("studioCanvasReadBadge");
  const deviceFrame = document.getElementById("studioDeviceFrame");

  const coverZone = document.getElementById("studioCoverZone");
  const coverEmpty = document.getElementById("studioCoverEmpty");
  const coverPreviewWrap = document.getElementById("postImagePreviewWrap");
  const removeCoverBtn = document.getElementById("studioRemoveCoverBtn");

  const validationAlert = document.getElementById("studioValidationAlert");
  const validationText = document.getElementById("studioValidationText");
  const validationClose = document.getElementById("studioValidationClose");
  const liveRegion = document.getElementById("studioLiveRegion");

  const announce = (message) => {
    if (!liveRegion) return;
    liveRegion.textContent = "";
    window.setTimeout(() => {
      liveRegion.textContent = message;
    }, 30);
  };

  let activeEditable = editor;
  let savedEditorRange = null;
  let savedTitleRange = null;

  try {
    document.execCommand("defaultParagraphSeparator", false, "p");
  } catch {
    // Ignore if unsupported
  }

  const escapeHtml = (str) =>
    String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const plainTextFromEl = (el) =>
    (el?.innerText || el?.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

  const plainTextFromEditor = () => plainTextFromEl(editor);
  const plainTextFromTitle = () => plainTextFromEl(titleEditor);

  const syncHiddenTitle = () => {
    if (!titleEditor || !titleInput) return;
    const plain = plainTextFromTitle();
    titleInput.value = plain ? titleEditor.innerHTML.trim() : "";
  };

  const syncHiddenContent = () => {
    const html = editor.innerHTML.trim();
    const plain = plainTextFromEditor();
    hiddenContent.value = plain || /<img\b|<hr\b/i.test(html) ? html : "";
  };

  // Hydrate title editor from initial hidden textarea value
  if (titleEditor && titleInput) {
    const initialTitleRaw = (titleInput.value || "").trim();
    if (initialTitleRaw) {
      const looksLikeHtml = /<(strong|b|em|i|u|s|del|span|a|div|p)\b[^>]*>/i.test(initialTitleRaw);
      if (looksLikeHtml) {
        titleEditor.innerHTML = initialTitleRaw;
      } else {
        titleEditor.textContent = initialTitleRaw;
      }
    }

    titleEditor.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (subtitleInput) subtitleInput.focus();
        else editor.focus();
      }
    });

    titleEditor.addEventListener("paste", (e) => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData("text/plain").replace(/\r?\n+/g, " ");
      document.execCommand("insertText", false, text);
      syncHiddenTitle();
      updateMetricsAndPreview();
    });

    titleEditor.addEventListener("focus", () => {
      activeEditable = titleEditor;
    });

    titleEditor.addEventListener("input", () => {
      syncHiddenTitle();
      if (statusPill) statusPill.textContent = "Editing";
      updateMetricsAndPreview();
    });
  }

  // Skip-to-editor link support (#title -> focus titleEditor)
  document.querySelector('a[href="#title"]')?.addEventListener("click", (e) => {
    if (titleEditor) {
      e.preventDefault();
      titleEditor.focus();
    }
  });

  // Hydrate editor from initial textarea content (supports both HTML and legacy plain text)
  const initialRaw = (hiddenContent.value || "").trim();
  if (initialRaw) {
    const looksLikeHtml = /<(p|h[2-4]|div|blockquote|ul|ol|figure|img|strong|em|br|hr|details)\b[^>]*>/i.test(initialRaw);
    if (looksLikeHtml) {
      editor.innerHTML = initialRaw;
    } else {
      editor.innerHTML = initialRaw
        .split(/\n{2,}/)
        .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
        .join("");
    }
  }

  editor.addEventListener("focus", () => {
    activeEditable = editor;
  });

  // Selection save/restore helpers for modals & toolbar
  const saveSelection = (target = activeEditable) => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (titleEditor && titleEditor.contains(range.commonAncestorContainer)) {
        savedTitleRange = range.cloneRange();
        activeEditable = titleEditor;
      } else if (editor.contains(range.commonAncestorContainer)) {
        savedEditorRange = range.cloneRange();
        if (target !== titleEditor) activeEditable = editor;
      }
    }
  };

  const restoreSelection = (target = activeEditable) => {
    const el = target === titleEditor && titleEditor ? titleEditor : editor;
    const range = el === titleEditor ? savedTitleRange : savedEditorRange;
    el.focus();
    if (!range || !range.commonAncestorContainer || !range.commonAncestorContainer.isConnected) return;
    if (!el.contains(range.commonAncestorContainer)) return;
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const insertHtmlAtCursor = (html, target = activeEditable) => {
    const el = target === titleEditor && titleEditor ? titleEditor : editor;
    restoreSelection(el);
    if (document.queryCommandSupported && document.queryCommandSupported("insertHTML")) {
      document.execCommand("insertHTML", false, html);
    } else {
      el.insertAdjacentHTML("beforeend", html);
    }
    syncHiddenTitle();
    syncHiddenContent();
    updateMetricsAndPreview();
  };

  const BLOCK_SPLIT_SELECTOR = "p, div, li, h1, h2, h3, h4, h5, h6, blockquote, summary";

  const extractSelectedHtmlLines = (range) => {
    if (!range || range.collapsed) return [];
    const frag = range.cloneContents();
    const tmp = document.createElement("div");
    tmp.appendChild(frag);
    const lines = [];

    const flushTextOrInline = (nodeList) => {
      const wrap = document.createElement("div");
      nodeList.forEach((n) => wrap.appendChild(n));
      const parts = wrap.innerHTML.split(/<br\s*\/?>/i);
      parts.forEach((part) => {
        const probe = document.createElement("div");
        probe.innerHTML = part;
        const txt = (probe.textContent || "").replace(/\u00a0/g, " ").trim();
        if (txt) lines.push(part.trim());
      });
    };

    const inlineBuf = [];
    const flushInlineBuf = () => {
      if (inlineBuf.length > 0) {
        flushTextOrInline(inlineBuf.splice(0, inlineBuf.length));
      }
    };

    const walk = (parent) => {
      [...parent.childNodes].forEach((child) => {
        if (child.nodeType === Node.ELEMENT_NODE && child.matches(BLOCK_SPLIT_SELECTOR)) {
          flushInlineBuf();
          if (child.querySelector(BLOCK_SPLIT_SELECTOR)) {
            walk(child);
          } else {
            flushTextOrInline([...child.cloneNode(true).childNodes]);
          }
        } else {
          inlineBuf.push(child.cloneNode(true));
        }
      });
      flushInlineBuf();
    };

    walk(tmp);
    return lines;
  };

  const getTopLevelBlock = (node) => {
    let cur = node && node.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    while (cur && cur.parentElement && cur.parentElement !== editor) {
      cur = cur.parentElement;
    }
    return cur && cur.parentElement === editor ? cur : null;
  };

  const getSimpleTextBlock = (node) => {
    const el = node && node.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    if (!el || !editor.contains(el)) return null;
    const block = el.closest("p, h2, h3, h4, blockquote");
    return block && editor.contains(block) ? block : null;
  };

  const isBlockEmpty = (el) => {
    if (!el) return true;
    const txt = (el.textContent || "").replace(/\u00a0/g, " ").trim();
    return txt.length === 0 && !el.querySelector("img, hr");
  };

  const placeCursorInside = (el, toEnd = false) => {
    if (!el) return;
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(!toEnd);
    sel.removeAllRanges();
    sel.addRange(range);
    saveSelection(editor);
  };

  const selectNodeText = (el) => {
    if (!el) return;
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
    saveSelection(editor);
  };

  const CONTAINER_SELECTOR = ".ed-grid-2, .ed-accordion, .ed-callout, .ed-tip, .ed-quote, .ed-btn-wrap";
  const SIMPLE_CONVERT_TYPES = new Set(["heading", "subheading", "dropcap", "lead", "quote", "bulletlist", "orderedlist", "paragraph"]);

  const buildBlockHtml = (type, linesHtml, currentBlock) => {
    const hasLines = linesHtml.length > 0;
    const joinedInline = linesHtml.join(" ");
    const joinedBr = linesHtml.join("<br>");

    switch (type) {
      case "paragraph":
        return {
          html: hasLines ? `<p>${joinedBr}</p>` : `<p><br></p>`,
          focusSelector: "p",
        };
      case "heading":
        if (currentBlock && currentBlock.tagName === "H2") {
          return { html: hasLines ? `<p>${joinedBr}</p>` : `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines ? `<h2>${joinedBr}</h2>` : `<h2 data-placeholder="Heading..."><br></h2>`,
          focusSelector: "h2",
        };
      case "subheading":
        if (currentBlock && currentBlock.tagName === "H3") {
          return { html: hasLines ? `<p>${joinedBr}</p>` : `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines ? `<h3>${joinedBr}</h3>` : `<h3 data-placeholder="Subheading..."><br></h3>`,
          focusSelector: "h3",
        };
      case "dropcap":
        if (currentBlock && currentBlock.classList.contains("ed-dropcap")) {
          return { html: hasLines ? `<p>${joinedInline}</p>` : `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines
            ? `<p class="ed-dropcap">${joinedInline}</p>`
            : `<p class="ed-dropcap" data-placeholder="Write drop-cap paragraph..."><br></p>`,
          focusSelector: "p.ed-dropcap",
        };
      case "lead":
        if (currentBlock && currentBlock.classList.contains("ed-lead")) {
          return { html: hasLines ? `<p>${joinedInline}</p>` : `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines
            ? `<p class="ed-lead">${joinedInline}</p>`
            : `<p class="ed-lead" data-placeholder="Write lead summary..."><br></p>`,
          focusSelector: "p.ed-lead",
        };
      case "quote":
        if (currentBlock && (currentBlock.tagName === "BLOCKQUOTE" || currentBlock.classList.contains("ed-quote"))) {
          return { html: hasLines ? `<p>${joinedBr}</p>` : `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines
            ? `<blockquote class="ed-quote">${joinedBr}</blockquote>`
            : `<blockquote class="ed-quote" data-placeholder="Write quote..."><br></blockquote><p><br></p>`,
          focusSelector: "blockquote.ed-quote",
        };
      case "bulletlist":
        if (currentBlock && currentBlock.tagName === "UL") {
          return { html: linesHtml.map((l) => `<p>${l}</p>`).join("") || `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines
            ? `<ul>${linesHtml.map((l) => `<li>${l}</li>`).join("")}</ul>`
            : `<ul><li data-placeholder="List item..."><br></li></ul>`,
          focusSelector: "li",
        };
      case "orderedlist":
        if (currentBlock && currentBlock.tagName === "OL") {
          return { html: linesHtml.map((l) => `<p>${l}</p>`).join("") || `<p><br></p>`, focusSelector: "p" };
        }
        return {
          html: hasLines
            ? `<ol>${linesHtml.map((l) => `<li>${l}</li>`).join("")}</ol>`
            : `<ol><li data-placeholder="List item..."><br></li></ol>`,
          focusSelector: "li",
        };
      case "divider":
        return {
          html: `<hr class="ed-divider"><p><br></p>`,
          focusSelector: "p",
        };
      case "callout": {
        let html;
        if (linesHtml.length >= 2) {
          html = `<div class="ed-callout"><div class="ed-callout-title">${linesHtml[0]}</div><div class="ed-callout-body">${linesHtml.slice(1).join("<br>")}</div></div><p><br></p>`;
        } else if (linesHtml.length === 1) {
          html = `<div class="ed-callout"><div class="ed-callout-title" data-placeholder="Note title..."><br></div><div class="ed-callout-body">${linesHtml[0]}</div></div><p><br></p>`;
        } else {
          html = `<div class="ed-callout"><div class="ed-callout-title" data-placeholder="Note title..."><br></div><div class="ed-callout-body" data-placeholder="Write note..."><br></div></div><p><br></p>`;
        }
        return { html, focusSelector: ".ed-callout-body" };
      }
      case "tip":
        return {
          html: hasLines
            ? `<div class="ed-tip">${joinedBr}</div><p><br></p>`
            : `<div class="ed-tip" data-placeholder="Write styling tip..."><br></div><p><br></p>`,
          focusSelector: ".ed-tip",
        };
      case "button": {
        const plainBtnText = (() => {
          const d = document.createElement("div");
          d.innerHTML = joinedInline;
          return (d.textContent || "").trim();
        })();
        return {
          html: plainBtnText
            ? `<div class="ed-btn-wrap"><a href="/posts" class="ed-btn">${escapeHtml(plainBtnText)}</a></div><p><br></p>`
            : `<div class="ed-btn-wrap"><a href="/posts" class="ed-btn" data-placeholder="Button text..."><br></a></div><p><br></p>`,
          focusSelector: ".ed-btn",
        };
      }
      case "accordion": {
        let html;
        let focusSelector = "details.ed-accordion > p";
        if (linesHtml.length >= 2) {
          html = `<details class="ed-accordion" open><summary>${linesHtml[0]}</summary><p>${linesHtml.slice(1).join("<br>")}</p></details><p><br></p>`;
        } else if (linesHtml.length === 1) {
          html = `<details class="ed-accordion" open><summary>${linesHtml[0]}</summary><p data-placeholder="Accordion content..."><br></p></details><p><br></p>`;
        } else {
          html = `<details class="ed-accordion" open><summary data-placeholder="Accordion title..."><br></summary><p data-placeholder="Accordion content..."><br></p></details><p><br></p>`;
          focusSelector = "details.ed-accordion > summary";
        }
        return { html, focusSelector };
      }
      case "gallery2": {
        let col1Html = `<p data-placeholder="Column 1..."><br></p>`;
        let col2Html = `<p data-placeholder="Column 2..."><br></p>`;
        if (linesHtml.length >= 2) {
          const mid = Math.ceil(linesHtml.length / 2);
          col1Html = linesHtml.slice(0, mid).map((l) => `<p>${l}</p>`).join("");
          col2Html = linesHtml.slice(mid).map((l) => `<p>${l}</p>`).join("");
        } else if (linesHtml.length === 1) {
          col1Html = `<p>${linesHtml[0]}</p>`;
        }
        return {
          html: `<div class="ed-grid-2"><div class="ed-grid-col">${col1Html}</div><div class="ed-grid-col">${col2Html}</div></div><p><br></p>`,
          focusSelector: ".ed-grid-col p",
        };
      }
      default:
        return null;
    }
  };

  const insertBlockIntoCanvas = (type) => {
    restoreSelection(editor);
    const sel = window.getSelection();
    let range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    if (!range || !editor.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    }

    const anchorEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;

    const topBlock = getTopLevelBlock(range.commonAncestorContainer);
    const simpleBlock = getSimpleTextBlock(range.commonAncestorContainer);
    const enclosingContainer = anchorEl ? anchorEl.closest(CONTAINER_SELECTOR) : null;
    const isTopLevelSimple = Boolean(
      topBlock &&
        simpleBlock &&
        topBlock === simpleBlock &&
        !enclosingContainer,
    );

    let linesHtml = [];
    let replaceWholeTopBlock = false;
    let currentBlockForToggle = null;

    if (!range.collapsed) {
      linesHtml = extractSelectedHtmlLines(range);
      if (isTopLevelSimple) {
        const blockText = (topBlock.textContent || "").replace(/\u00a0/g, " ").trim();
        const selText = (range.toString() || "").replace(/\u00a0/g, " ").trim();
        if (blockText && selText === blockText) {
          replaceWholeTopBlock = true;
          currentBlockForToggle = topBlock;
        }
      } else if (topBlock && (topBlock.tagName === "UL" || topBlock.tagName === "OL")) {
        const blockText = (topBlock.textContent || "").replace(/\u00a0/g, " ").trim();
        const selText = (range.toString() || "").replace(/\u00a0/g, " ").trim();
        if (blockText && selText === blockText) {
          replaceWholeTopBlock = true;
          currentBlockForToggle = topBlock;
        }
      }
    } else if (SIMPLE_CONVERT_TYPES.has(type) && isTopLevelSimple && !isBlockEmpty(topBlock)) {
      // Word-like behavior: cursor inside a non-empty paragraph/heading converts that block
      linesHtml = extractSelectedHtmlLines((() => {
        const r = document.createRange();
        r.selectNodeContents(topBlock);
        return r;
      })());
      replaceWholeTopBlock = true;
      currentBlockForToggle = topBlock;
    } else if (
      (type === "bulletlist" || type === "orderedlist") &&
      topBlock &&
      (topBlock.tagName === "UL" || topBlock.tagName === "OL")
    ) {
      linesHtml = [...topBlock.querySelectorAll("li")].map((li) => li.innerHTML.trim()).filter(Boolean);
      replaceWholeTopBlock = true;
      currentBlockForToggle = topBlock;
    }

    const built = buildBlockHtml(type, linesHtml, currentBlockForToggle);
    if (!built) return;

    const tpl = document.createElement("template");
    tpl.innerHTML = built.html;
    const insertedNodes = [...tpl.content.childNodes];
    const focusTarget = built.focusSelector ? tpl.content.querySelector(built.focusSelector) : null;

    if (replaceWholeTopBlock && topBlock && editor.contains(topBlock)) {
      // Replace the entire top-level block cleanly (no nesting)
      let refNode = topBlock;
      insertedNodes.forEach((node) => {
        refNode.after(node);
        refNode = node;
      });
      topBlock.remove();
    } else if (!range.collapsed) {
      if (isTopLevelSimple && topBlock && editor.contains(topBlock)) {
        // Partial selection inside a top-level <p>/<h2>/etc.: split cleanly so block is never nested inside <p>
        const beforeRange = document.createRange();
        beforeRange.setStart(topBlock, 0);
        beforeRange.setEnd(range.startContainer, range.startOffset);

        const afterRange = document.createRange();
        afterRange.setStart(range.endContainer, range.endOffset);
        afterRange.setEnd(topBlock, topBlock.childNodes.length);

        const beforeFrag = beforeRange.cloneContents();
        const afterFrag = afterRange.cloneContents();
        const tag = topBlock.tagName.toLowerCase();

        const beforeEl = document.createElement(tag);
        if (topBlock.className) beforeEl.className = topBlock.className;
        beforeEl.appendChild(beforeFrag);

        const afterEl = document.createElement(tag);
        if (topBlock.className) afterEl.className = topBlock.className;
        afterEl.appendChild(afterFrag);

        const anchorParent = topBlock;
        let refNode = anchorParent;
        if (!isBlockEmpty(beforeEl)) {
          refNode.after(beforeEl);
          refNode = beforeEl;
        }
        insertedNodes.forEach((node) => {
          refNode.after(node);
          refNode = node;
        });
        if (!isBlockEmpty(afterEl)) {
          refNode.after(afterEl);
        }
        anchorParent.remove();
      } else {
        range.deleteContents();
        const parentBlock = getTopLevelBlock(range.startContainer);
        if (parentBlock && isBlockEmpty(parentBlock)) {
          let refNode = parentBlock;
          insertedNodes.forEach((node) => {
            refNode.after(node);
            refNode = node;
          });
          parentBlock.remove();
        } else if (parentBlock && editor.contains(parentBlock)) {
          let refNode = parentBlock;
          insertedNodes.forEach((node) => {
            refNode.after(node);
            refNode = node;
          });
        } else {
          const frag = document.createDocumentFragment();
          insertedNodes.forEach((n) => frag.appendChild(n));
          range.insertNode(frag);
        }
      }
    } else {
      // Collapsed cursor on empty block or inserting a container/visual block
      if (topBlock && isBlockEmpty(topBlock) && !enclosingContainer) {
        let refNode = topBlock;
        insertedNodes.forEach((node) => {
          refNode.after(node);
          refNode = node;
        });
        topBlock.remove();
      } else if (enclosingContainer && editor.contains(enclosingContainer)) {
        let outer = enclosingContainer;
        while (outer.parentElement && outer.parentElement !== editor) {
          const parentC = outer.parentElement.closest(CONTAINER_SELECTOR);
          if (!parentC) break;
          outer = parentC;
        }
        let refNode = outer;
        insertedNodes.forEach((node) => {
          refNode.after(node);
          refNode = node;
        });
      } else if (topBlock && editor.contains(topBlock)) {
        let refNode = topBlock;
        insertedNodes.forEach((node) => {
          refNode.after(node);
          refNode = node;
        });
      } else {
        const frag = document.createDocumentFragment();
        insertedNodes.forEach((n) => frag.appendChild(n));
        range.insertNode(frag);
      }
    }

    if (focusTarget && editor.contains(focusTarget)) {
      if (linesHtml.length > 0 && SIMPLE_CONVERT_TYPES.has(type)) {
        selectNodeText(focusTarget);
      } else {
        placeCursorInside(focusTarget, linesHtml.length > 0);
      }
    } else if (insertedNodes.length > 0) {
      const lastNode = insertedNodes[insertedNodes.length - 1];
      const afterRange = document.createRange();
      afterRange.setStartAfter(lastNode);
      afterRange.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(afterRange);
      saveSelection(editor);
    }

    syncHiddenContent();
    updateMetricsAndPreview();
    updateToolbarActiveStates();
    updateSelectionToolbar();
  };

  const BLOCK_SNIPPETS = {
    divider: '<hr class="ed-divider"><p><br></p>',
  };

  const EDITORIAL_TEMPLATES = {
    runway:
      '<p class="ed-dropcap">As the doors closed inside the historic salon, the collection opened with a masterclass in quiet tailoring and fluid movement.</p>' +
      "<h2>Key Silhouettes &amp; Palette</h2>" +
      "<p>From softened shoulders to elongated coats, the palette moved effortlessly through bone, espresso, and deep burgundy.</p>" +
      '<blockquote class="ed-quote">“We wanted every garment to feel lived-in from the very first wear.”</blockquote>' +
      '<div class="ed-callout"><div class="ed-callout-title">Front-Row Verdict</div><div class="ed-callout-body">Standout craftsmanship in outerwear and knitwear makes this one of the most wearable collections of the week.</div></div><p><br></p>',
    lookbook:
      '<p class="ed-lead">Captured between shows: how editors and stylists are layering monochrome textures this season.</p>' +
      '<div class="ed-grid-2"><div class="ed-grid-col"><h4>Morning Coffee Run</h4><p>Oversized trench, vintage denim, and sleek leather loafers.</p></div><div class="ed-grid-col"><h4>Gallery Opening</h4><p>Column midi skirt, fine-gauge turtleneck, and mini top-handle bag.</p></div></div>' +
      '<div class="ed-tip"><strong>Styling Tip:</strong> Keep your color palette to two neutrals and let texture—suede, wool, silk—create the contrast.</div>' +
      '<div class="ed-btn-wrap"><a href="/posts?category=Streetwear" class="ed-btn">Browse More Street Style →</a></div><p><br></p>',
    capsule:
      "<h2>The 5-Piece Essential Checklist</h2>" +
      "<ul><li>Double-faced wool coat in camel or espresso</li><li>Crisp oversized cotton poplin shirt</li><li>High-rise tailored trousers</li><li>Fine merino crew-neck knit</li><li>Classic leather ankle boots</li></ul>" +
      '<details class="ed-accordion" open><summary>Garment Care &amp; Longevity</summary><p>Air out wool garments between wears and use a cedar brush to keep fibers fresh without over-washing.</p></details><p><br></p>',
    spotlight:
      '<p class="ed-dropcap">Inside a sunlit studio, the independent label is rewriting the rules of slow luxury—one small-batch release at a time.</p>' +
      "<h3>On Inspiration &amp; Process</h3>" +
      "<p><strong>Q: Where did this collection begin?</strong><br>It started with archival workwear jackets and the idea of translating that durability into eveningwear.</p>" +
      '<blockquote class="ed-quote">“When you respect the fabric, the silhouette reveals itself.”</blockquote><p><br></p>',
  };

  // Image Modal Logic
  const imageModalEl = document.getElementById("studioImageModal");
  const inlineImgFile = document.getElementById("studioInlineImgFile");
  const inlineImgUrl = document.getElementById("studioInlineImgUrl");
  const inlineImgCaption = document.getElementById("studioInlineImgCaption");
  const confirmImgBtn = document.getElementById("studioConfirmImgBtn");

  const openImageModal = () => {
    saveSelection(editor);
    if (inlineImgUrl) inlineImgUrl.value = "";
    if (inlineImgCaption) inlineImgCaption.value = "";
    if (imageModalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(imageModalEl).show();
    }
  };

  if (inlineImgFile) {
    inlineImgFile.addEventListener("change", () => {
      const file = inlineImgFile.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1100;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            if (inlineImgUrl) inlineImgUrl.value = canvas.toDataURL("image/jpeg", 0.84);
          }
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }

  if (confirmImgBtn) {
    confirmImgBtn.addEventListener("click", () => {
      const src = (inlineImgUrl?.value || "").trim();
      if (!src) return;
      const caption = (inlineImgCaption?.value || "").trim();
      const figHtml = `<figure class="ed-figure"><img src="${escapeHtml(src)}" alt="${escapeHtml(caption || "Editorial image")}" />${
        caption ? `<figcaption class="ed-figcaption">${escapeHtml(caption)}</figcaption>` : ""
      }</figure><p><br></p>`;
      if (imageModalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(imageModalEl).hide();
      }
      restoreSelection(editor);
      const sel = window.getSelection();
      const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
      const topBlock = range ? getTopLevelBlock(range.commonAncestorContainer) : null;
      const tpl = document.createElement("template");
      tpl.innerHTML = figHtml;
      const nodes = [...tpl.content.childNodes];
      if (topBlock && editor.contains(topBlock)) {
        let ref = topBlock;
        nodes.forEach((n) => {
          ref.after(n);
          ref = n;
        });
        if (isBlockEmpty(topBlock)) topBlock.remove();
      } else {
        nodes.forEach((n) => editor.appendChild(n));
      }
      syncHiddenContent();
      updateMetricsAndPreview();
    });
  }

  // Link Modal Logic
  const linkModalEl = document.getElementById("studioLinkModal");
  const linkUrlInput = document.getElementById("studioLinkUrl");
  const linkTextInput = document.getElementById("studioLinkText");
  const confirmLinkBtn = document.getElementById("studioConfirmLinkBtn");

  const openLinkModal = () => {
    saveSelection(activeEditable);
    const activeRange = activeEditable === titleEditor ? savedTitleRange : savedEditorRange;
    const selectedText = activeRange ? activeRange.toString().trim() : "";
    if (linkUrlInput) linkUrlInput.value = "";
    if (linkTextInput) linkTextInput.value = selectedText;
    if (linkModalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(linkModalEl).show();
    }
  };

  if (confirmLinkBtn) {
    confirmLinkBtn.addEventListener("click", () => {
      const rawUrl = (linkUrlInput?.value || "").trim();
      if (!rawUrl) return;
      const safeUrl = /^https?:\/\//i.test(rawUrl) || rawUrl.startsWith("/") ? rawUrl : `https://${rawUrl}`;
      const text = (linkTextInput?.value || "").trim() || safeUrl;
      if (linkModalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(linkModalEl).hide();
      }
      insertHtmlAtCursor(`<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`, activeEditable);
    });
  }

  // Word-style Floating Selection Mini Toolbar
  const selectionToolbar = document.getElementById("studioSelectionToolbar");
  const canvasScroll = document.querySelector(".studio-canvas-scroll");

  const hideSelectionToolbar = () => {
    if (selectionToolbar) {
      selectionToolbar.classList.add("d-none");
      selectionToolbar.classList.remove("is-below");
    }
  };

  function updateSelectionToolbar() {
    if (!selectionToolbar) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !sel.toString().trim()) {
      hideSelectionToolbar();
      return;
    }
    const range = sel.getRangeAt(0);
    const inBody = editor.contains(range.commonAncestorContainer);
    const inTitle = Boolean(titleEditor && titleEditor.contains(range.commonAncestorContainer));
    if (!inBody && !inTitle) {
      hideSelectionToolbar();
      return;
    }

    selectionToolbar.querySelectorAll("[data-selection-body-only='true']").forEach((btn) => {
      btn.classList.toggle("d-none", inTitle);
    });

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideSelectionToolbar();
      return;
    }

    selectionToolbar.classList.remove("d-none");
    const tbWidth = selectionToolbar.offsetWidth || 260;
    const margin = 12;
    const halfW = tbWidth / 2;
    const rawCenterX = rect.left + rect.width / 2;
    const clampedX = Math.max(margin + halfW, Math.min(window.innerWidth - margin - halfW, rawCenterX));

    const placeBelow = rect.top < 110;
    selectionToolbar.classList.toggle("is-below", placeBelow);
    selectionToolbar.style.left = `${clampedX}px`;
    selectionToolbar.style.top = placeBelow ? `${rect.bottom + 10}px` : `${rect.top - 10}px`;
  }

  canvasScroll?.addEventListener("scroll", hideSelectionToolbar, { passive: true });
  window.addEventListener("resize", hideSelectionToolbar, { passive: true });

  // Rich Text Toolbar Commands (works on both Title and Content editors)
  const BODY_ONLY_CMDS = new Set(["insertUnorderedList", "insertOrderedList"]);
  document.querySelectorAll("[data-rte-cmd]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const cmd = btn.dataset.rteCmd;
      const target = BODY_ONLY_CMDS.has(cmd) ? editor : activeEditable;
      restoreSelection(target);
      document.execCommand(cmd, false, null);
      saveSelection(target);
      syncHiddenTitle();
      syncHiddenContent();
      updateMetricsAndPreview();
      updateToolbarActiveStates();
      updateSelectionToolbar();
    });
  });

  const blockSelect = document.getElementById("rteBlockSelect");
  if (blockSelect) {
    blockSelect.addEventListener("mousedown", () => saveSelection(editor));
    blockSelect.addEventListener("change", () => {
      const map = {
        P: "paragraph",
        H2: "heading",
        H3: "subheading",
        H4: "subheading",
        BLOCKQUOTE: "quote",
      };
      if (blockSelect.value === "H4") {
        restoreSelection(editor);
        document.execCommand("formatBlock", false, "<H4>");
        syncHiddenContent();
        updateMetricsAndPreview();
        updateToolbarActiveStates();
      } else {
        insertBlockIntoCanvas(map[blockSelect.value] || "paragraph");
      }
    });
  }

  const toggleHighlightOnSelection = (target) => {
    restoreSelection(target);
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const anchorEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    const existingHighlight = anchorEl ? anchorEl.closest("span.ed-highlight") : null;

    if (existingHighlight && target.contains(existingHighlight)) {
      const parent = existingHighlight.parentNode;
      const firstChild = existingHighlight.firstChild;
      const lastChild = existingHighlight.lastChild;
      while (existingHighlight.firstChild) {
        parent.insertBefore(existingHighlight.firstChild, existingHighlight);
      }
      parent.removeChild(existingHighlight);
      if (firstChild && lastChild) {
        const newRange = document.createRange();
        newRange.setStartBefore(firstChild);
        newRange.setEndAfter(lastChild);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    } else if (!range.collapsed) {
      const span = document.createElement("span");
      span.className = "ed-highlight";
      span.appendChild(range.extractContents());
      range.insertNode(span);
      const newRange = document.createRange();
      newRange.selectNodeContents(span);
      sel.removeAllRanges();
      sel.addRange(newRange);
    }
    saveSelection(target);
    syncHiddenTitle();
    syncHiddenContent();
    updateMetricsAndPreview();
    updateToolbarActiveStates();
    updateSelectionToolbar();
  };

  document.querySelectorAll("[data-rte-action]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const action = btn.dataset.rteAction;
      if (action === "link") openLinkModal();
      else if (action === "image") openImageModal();
      else if (action === "divider") insertBlockIntoCanvas("divider");
      else if (action === "highlight") {
        const target = activeEditable === titleEditor && titleEditor ? titleEditor : editor;
        toggleHighlightOnSelection(target);
      }
    });
  });

  function updateToolbarActiveStates() {
    ["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList"].forEach((cmd) => {
      document.querySelectorAll(`[data-rte-cmd="${cmd}"]`).forEach((btn) => {
        try {
          const active = document.queryCommandState(cmd);
          btn.classList.toggle("is-active", active);
          btn.setAttribute("aria-pressed", active ? "true" : "false");
        } catch {
          // Ignore unsupported state queries
        }
      });
    });

    const sel = window.getSelection();
    const anchorNode = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).commonAncestorContainer : null;
    const anchorEl = anchorNode && anchorNode.nodeType === Node.ELEMENT_NODE ? anchorNode : anchorNode?.parentElement;
    const inHighlight = Boolean(anchorEl && anchorEl.closest("span.ed-highlight"));
    document.querySelectorAll('[data-rte-action="highlight"]').forEach((btn) => {
      btn.classList.toggle("is-active", inHighlight);
      btn.setAttribute("aria-pressed", inHighlight ? "true" : "false");
    });

    if (blockSelect && anchorEl && editor.contains(anchorEl)) {
      const blk = anchorEl.closest("h2, h3, h4, blockquote, p");
      const tag = blk ? blk.tagName : "P";
      blockSelect.value = ["H2", "H3", "H4", "BLOCKQUOTE"].includes(tag) ? tag : "P";
    }
  }

  document.addEventListener("selectionchange", () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (
        (titleEditor && titleEditor.contains(range.commonAncestorContainer)) ||
        editor.contains(range.commonAncestorContainer)
      ) {
        saveSelection();
        updateToolbarActiveStates();
        updateSelectionToolbar();
        return;
      }
    }
    hideSelectionToolbar();
  });

  [editor, titleEditor].filter(Boolean).forEach((el) => {
    el.addEventListener("mouseup", () => window.setTimeout(updateSelectionToolbar, 10));
    el.addEventListener("keyup", () => window.setTimeout(updateSelectionToolbar, 10));
  });

  // Insert block helper (transforms selected text or inserts clean empty block)
  const triggerBlockInsert = (type) => {
    if (type === "image") {
      openImageModal();
      return;
    }
    insertBlockIntoCanvas(type);
    announce(`Inserted ${type} block`);
  };

  // Widget cards: click + native drag & drop (savedEditorRange already preserved on selectionchange)
  document.querySelectorAll("[data-block-type]").forEach((card) => {
    card.addEventListener("click", () => triggerBlockInsert(card.dataset.blockType));
    card.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", card.dataset.blockType || "");
    });
  });

  document.querySelectorAll("[data-quick-block]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => triggerBlockInsert(btn.dataset.quickBlock));
  });

  editor.addEventListener("dragover", (e) => {
    e.preventDefault();
    editor.classList.add("is-drag-over");
  });

  editor.addEventListener("dragleave", () => {
    editor.classList.remove("is-drag-over");
  });

  const VALID_BLOCK_TYPES = new Set([
    "heading",
    "subheading",
    "dropcap",
    "quote",
    "bulletlist",
    "orderedlist",
    "image",
    "gallery2",
    "divider",
    "lead",
    "callout",
    "tip",
    "button",
    "accordion",
  ]);

  editor.addEventListener("drop", (e) => {
    const blockType = e.dataTransfer?.getData("text/plain");
    editor.classList.remove("is-drag-over");
    if (blockType && VALID_BLOCK_TYPES.has(blockType)) {
      e.preventDefault();
      editor.focus();
      triggerBlockInsert(blockType);
    }
  });

  // Widget Search
  const widgetSearchInput = document.getElementById("widgetSearchInput");
  if (widgetSearchInput) {
    widgetSearchInput.addEventListener("input", () => {
      const q = widgetSearchInput.value.trim().toLowerCase();
      document.querySelectorAll("[data-block-type]").forEach((card) => {
        const hay = `${card.dataset.blockLabel || ""} ${card.textContent || ""}`.toLowerCase();
        card.classList.toggle("d-none", Boolean(q) && !hay.includes(q));
      });
    });
  }

  // 1-Click Templates
  document.querySelectorAll("[data-template-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tpl = EDITORIAL_TEMPLATES[btn.dataset.templateId];
      if (!tpl) return;
      const hasContent = plainTextFromEditor().length > 0;
      if (hasContent) {
        editor.insertAdjacentHTML("beforeend", tpl);
      } else {
        editor.innerHTML = tpl;
      }
      syncHiddenContent();
      updateMetricsAndPreview();
      if (statusPill) statusPill.textContent = "Template applied";
      announce(`Applied ${btn.dataset.templateId} template`);
    });
  });

  // Panel Tabs (Left & Right) with ArrowLeft / ArrowRight keyboard support
  const wireTabs = (tabAttr, paneAttr) => {
    const tabs = [...document.querySelectorAll(`[${tabAttr}]`)];
    const activateTab = (tab) => {
      const target = tab.getAttribute(tabAttr);
      tabs.forEach((t) => {
        const active = t.getAttribute(tabAttr) === target;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", active ? "true" : "false");
      });
      document.querySelectorAll(`[${paneAttr}]`).forEach((p) => {
        p.classList.toggle("d-none", p.getAttribute(paneAttr) !== target);
      });
    };
    tabs.forEach((tab, idx) => {
      tab.addEventListener("click", () => activateTab(tab));
      tab.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const nextIdx = e.key === "ArrowRight" ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
          tabs[nextIdx].focus();
          activateTab(tabs[nextIdx]);
        }
      });
    });
  };
  wireTabs("data-left-tab", "data-left-pane");
  wireTabs("data-right-tab", "data-right-pane");

  // Responsive Device Preview Switcher
  document.querySelectorAll("[data-device-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.deviceMode;
      document.querySelectorAll("[data-device-mode]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
      if (deviceFrame) {
        deviceFrame.classList.toggle("is-tablet", mode === "tablet");
        deviceFrame.classList.toggle("is-mobile", mode === "mobile");
      }
      announce(`Switched preview to ${mode} width`);
    });
  });

  // Mobile Drawer Toggles + Escape close
  const leftDrawer = document.getElementById("studioLeftDrawer");
  const rightDrawer = document.getElementById("studioRightDrawer");
  let lastDrawerTrigger = null;
  document.querySelectorAll("[data-toggle-drawer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      lastDrawerTrigger = btn;
      const side = btn.dataset.toggleDrawer;
      if (side === "left" && leftDrawer) {
        leftDrawer.classList.toggle("is-open");
        rightDrawer?.classList.remove("is-open");
      } else if (side === "right" && rightDrawer) {
        rightDrawer.classList.toggle("is-open");
        leftDrawer?.classList.remove("is-open");
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hideSelectionToolbar();
      const wasOpen = leftDrawer?.classList.contains("is-open") || rightDrawer?.classList.contains("is-open");
      leftDrawer?.classList.remove("is-open");
      rightDrawer?.classList.remove("is-open");
      if (wasOpen && lastDrawerTrigger) {
        lastDrawerTrigger.focus();
      }
    }
  });
  // Cover Zone Sync
  const syncCoverZoneState = () => {
    const val = (imageUrlInput?.value || "").trim();
    const hasCover = Boolean(val);
    coverZone?.classList.toggle("has-image", hasCover);
    coverEmpty?.classList.toggle("d-none", hasCover);
    coverPreviewWrap?.classList.toggle("d-none", !hasCover);
    const miniThumb = document.getElementById("miniCardThumb");
    if (miniThumb) {
      if (hasCover) {
        miniThumb.src = val;
        miniThumb.classList.remove("d-none");
      } else {
        miniThumb.classList.add("d-none");
      }
    }
  };

  if (imageUrlInput) {
    imageUrlInput.addEventListener("input", syncCoverZoneState);
    const observer = new MutationObserver(syncCoverZoneState);
    observer.observe(imageUrlInput, { attributes: true });
    document.querySelectorAll("[data-sample-img]").forEach((btn) => {
      btn.addEventListener("click", () => setTimeout(syncCoverZoneState, 20));
    });
    document.querySelector("[data-post-image-file]")?.addEventListener("change", () => {
      setTimeout(syncCoverZoneState, 250);
    });
  }

  if (removeCoverBtn && imageUrlInput) {
    removeCoverBtn.addEventListener("click", () => {
      imageUrlInput.value = "";
      imageUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
      syncCoverZoneState();
    });
  }

  // Audience Segmented Toggle
  document.querySelectorAll("[data-vis-choice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.visChoice;
      if (visibilitySelect) visibilitySelect.value = val;
      document.querySelectorAll("[data-vis-choice]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
    });
  });

  // Interactive Style Tag Chips
  const tagInput = document.getElementById("studioTagInput");
  const addTagBtn = document.getElementById("studioAddTagBtn");
  const tagChipsWrap = document.getElementById("studioTagChips");
  let tagsList = (tagsHiddenInput?.value || "")
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);

  const renderTags = () => {
    if (tagsHiddenInput) tagsHiddenInput.value = tagsList.join(", ");
    if (tagChipsWrap) {
      tagChipsWrap.innerHTML = tagsList
        .map(
          (tag, idx) =>
            `<span class="studio-tag-chip">#${escapeHtml(tag)}<button type="button" data-remove-tag="${idx}" aria-label="Remove ${escapeHtml(tag)}">&times;</button></span>`,
        )
        .join("");
      tagChipsWrap.querySelectorAll("[data-remove-tag]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.removeTag);
          tagsList.splice(i, 1);
          renderTags();
          updateMetricsAndPreview();
        });
      });
    }
  };

  const addTagFromInput = () => {
    if (!tagInput) return;
    const raw = tagInput.value.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean);
    raw.forEach((t) => {
      if (!tagsList.some((existing) => existing.toLowerCase() === t.toLowerCase())) {
        tagsList.push(t);
      }
    });
    tagInput.value = "";
    renderTags();
    updateMetricsAndPreview();
  };

  if (tagInput) {
    tagInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        addTagFromInput();
      }
    });
  }
  if (addTagBtn) addTagBtn.addEventListener("click", addTagFromInput);
  renderTags();

  // Live Word Count, Read Time & Feed Card Preview
  function updateMetricsAndPreview() {
    const plain = plainTextFromEditor();
    const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
    const estMin = Math.max(1, Math.ceil(words / 180));
    const displayMin = readTimeInput && readTimeInput.value ? Number(readTimeInput.value) || estMin : estMin;

    if (metricsPill) metricsPill.textContent = `${words} word${words === 1 ? "" : "s"} · ~${displayMin} min read`;
    if (canvasReadBadge) canvasReadBadge.innerHTML = `<i class="bi bi-clock me-1"></i>${displayMin} min read`;

    const miniCat = document.getElementById("miniCardCategory");
    const miniTitle = document.getElementById("miniCardTitle");
    const miniExcerpt = document.getElementById("miniCardExcerpt");
    const miniTags = document.getElementById("miniCardTags");

    if (miniCat && categorySelect) miniCat.textContent = categorySelect.value || "Category";
    if (miniTitle) {
      const plainTitle = plainTextFromTitle();
      miniTitle.innerHTML = plainTitle && titleEditor ? titleEditor.innerHTML.trim() : "Your Editorial Headline";
    }
    if (miniExcerpt) {
      miniExcerpt.textContent = plain ? (plain.length > 120 ? `${plain.slice(0, 117)}...` : plain) : "Your story excerpt will appear here as readers browse the feed.";
    }
    if (miniTags) {
      miniTags.innerHTML = tagsList
        .slice(0, 4)
        .map((t) => `<span class="badge rounded-pill bg-light text-secondary fw-normal" style="font-size: 0.68rem;">#${escapeHtml(t)}</span>`)
        .join("");
    }
  }

  editor.addEventListener("input", () => {
    syncHiddenContent();
    if (statusPill) statusPill.textContent = "Editing";
    updateMetricsAndPreview();
  });
  titleInput?.addEventListener("input", updateMetricsAndPreview);
  subtitleInput?.addEventListener("input", updateMetricsAndPreview);
  categorySelect?.addEventListener("change", updateMetricsAndPreview);
  readTimeInput?.addEventListener("input", updateMetricsAndPreview);
  updateMetricsAndPreview();
  syncCoverZoneState();

  // Reader Preview Modal
  const previewBtn = document.getElementById("studioPreviewBtn");
  const previewModalEl = document.getElementById("studioPreviewModal");
  if (previewBtn && previewModalEl) {
    previewBtn.addEventListener("click", () => {
      syncHiddenTitle();
      syncHiddenContent();
      document.getElementById("previewCategoryBadge").textContent = categorySelect?.value || "Fashion";
      const previewTitleEl = document.getElementById("previewTitle");
      if (previewTitleEl) {
        const plainTitle = plainTextFromTitle();
        previewTitleEl.innerHTML = plainTitle && titleEditor ? titleEditor.innerHTML.trim() : "Untitled Story";
      }
      const subEl = document.getElementById("previewSubtitle");
      const subVal = subtitleInput?.value.trim() || "";
      subEl.textContent = subVal;
      subEl.classList.toggle("d-none", !subVal);

      const coverEl = document.getElementById("previewCoverImg");
      const coverVal = imageUrlInput?.value.trim() || "";
      if (coverVal) {
        coverEl.src = coverVal;
        coverEl.classList.remove("d-none");
      } else {
        coverEl.classList.add("d-none");
      }

      document.getElementById("previewRichBody").innerHTML = editor.innerHTML || "<p class='text-secondary'>No content yet.</p>";
      document.getElementById("previewReadTimeBadge").innerHTML = canvasReadBadge?.innerHTML || "";
      if (window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(previewModalEl).show();
      }
    });
  }

  // Validation Alert Close
  validationClose?.addEventListener("click", () => {
    validationAlert?.classList.add("d-none");
  });

  // Form Submit Sync & Validation (runs in capture phase before app.js double-submit lock)
  form.addEventListener(
    "submit",
    (e) => {
      syncHiddenTitle();
      syncHiddenContent();
      const titleOk = Boolean(plainTextFromTitle());
      const catOk = Boolean(categorySelect?.value.trim());
      const bodyOk = plainTextFromEditor().length > 0;

      if (!titleOk || !catOk || !bodyOk) {
        e.preventDefault();
        e.stopPropagation();
        titleEditor?.setAttribute("aria-invalid", titleOk ? "false" : "true");
        categorySelect?.setAttribute("aria-invalid", catOk ? "false" : "true");
        editor.setAttribute("aria-invalid", bodyOk ? "false" : "true");
        if (validationText && validationAlert) {
          validationText.textContent = !titleOk
            ? "Please enter a headline for your post."
            : !catOk
              ? "Please select a Fashion Category in the right Settings panel."
              : "Please write your post content before publishing.";
          validationAlert.classList.remove("d-none");
        }
        if (!titleOk) titleEditor?.focus();
        else if (!catOk) categorySelect?.focus();
        else editor.focus();
      } else {
        titleEditor?.removeAttribute("aria-invalid");
        categorySelect?.removeAttribute("aria-invalid");
        editor.removeAttribute("aria-invalid");
      }
    },
    true,
  );
});
