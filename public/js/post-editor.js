document.addEventListener("DOMContentLoaded", () => {
  const form = document.querySelector("[data-post-studio-form]");
  const editor = document.getElementById("richEditorCanvas");
  const hiddenContent = document.getElementById("content");
  if (!form || !editor || !hiddenContent) return;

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

  let savedRange = null;

  const escapeHtml = (str) =>
    String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const plainTextFromEditor = () =>
    (editor.innerText || editor.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

  const syncHiddenContent = () => {
    const html = editor.innerHTML.trim();
    const plain = plainTextFromEditor();
    hiddenContent.value = plain || /<img\b|<hr\b/i.test(html) ? html : "";
  };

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

  // Selection save/restore helpers for modals
  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        savedRange = range.cloneRange();
      }
    }
  };

  const restoreSelection = () => {
    editor.focus();
    if (!savedRange) return;
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
  };

  const insertHtmlAtCursor = (html) => {
    restoreSelection();
    if (document.queryCommandSupported && document.queryCommandSupported("insertHTML")) {
      document.execCommand("insertHTML", false, html);
    } else {
      editor.insertAdjacentHTML("beforeend", html);
    }
    syncHiddenContent();
    updateMetricsAndPreview();
  };

  // Block Templates Library (Elementor-Style Widgets)
  const BLOCK_SNIPPETS = {
    heading: "<h2>Editorial Section Heading</h2><p>Continue your story here...</p>",
    subheading: "<h3>Subheading Title</h3><p>Add supporting details here...</p>",
    dropcap: '<p class="ed-dropcap">The atelier lights dimmed as the first silhouette stepped onto the runway, setting a quiet, architectural tone for the entire season.</p>',
    quote: '<blockquote class="ed-quote">“True elegance is never loud; it lingers in proportion, texture, and restraint.”</blockquote><p><br></p>',
    bulletlist: "<ul><li>Tailored wool overcoat in warm espresso</li><li>Structured leather tote with brushed brass hardware</li><li>Minimalist kitten-heel slingbacks</li></ul>",
    orderedlist: "<ol><li>Start with a breathable silk or cotton base layer</li><li>Anchor the silhouette with structured outerwear</li><li>Finish with one sculptural metallic accent</li></ol>",
    lead: '<p class="ed-lead">A concise editorial summary that frames the mood, palette, and key takeaways of this season’s edit.</p>',
    divider: '<hr class="ed-divider"><p><br></p>',
    callout: '<div class="ed-callout"><div class="ed-callout-title">Designer Note</div><div class="ed-callout-body">Crafted from deadstock Italian cashmere with hand-finished seams—this piece anchors the entire capsule.</div></div><p><br></p>',
    tip: '<div class="ed-tip"><strong>Styling Tip:</strong> Pair relaxed wide-leg trousers with a cropped boxy jacket to balance proportions effortlessly.</div><p><br></p>',
    button: '<div class="ed-btn-wrap"><a href="/posts" class="ed-btn">Explore the Collection →</a></div><p><br></p>',
    accordion: '<details class="ed-accordion" open><summary>Fabric &amp; Care Guide</summary><p>Dry clean only or steam gently on low heat. Store folded in breathable cotton garment bags.</p></details><p><br></p>',
    gallery2:
      '<div class="ed-grid-2"><div class="ed-grid-col"><h4>Look 01 — Day</h4><p>Crisp poplin shirting paired with tailored charcoal pleats.</p></div><div class="ed-grid-col"><h4>Look 02 — Evening</h4><p>Fluid bias-cut silk with sculptural gold earrings.</p></div></div><p><br></p>',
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
    saveSelection();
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
      insertHtmlAtCursor(figHtml);
    });
  }

  // Link Modal Logic
  const linkModalEl = document.getElementById("studioLinkModal");
  const linkUrlInput = document.getElementById("studioLinkUrl");
  const linkTextInput = document.getElementById("studioLinkText");
  const confirmLinkBtn = document.getElementById("studioConfirmLinkBtn");

  const openLinkModal = () => {
    saveSelection();
    const selectedText = savedRange ? savedRange.toString().trim() : "";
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
      insertHtmlAtCursor(`<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`);
    });
  }

  // Rich Text Toolbar Commands
  document.querySelectorAll("[data-rte-cmd]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const cmd = btn.dataset.rteCmd;
      editor.focus();
      document.execCommand(cmd, false, null);
      syncHiddenContent();
      updateMetricsAndPreview();
      updateToolbarActiveStates();
    });
  });

  const blockSelect = document.getElementById("rteBlockSelect");
  if (blockSelect) {
    blockSelect.addEventListener("change", () => {
      editor.focus();
      document.execCommand("formatBlock", false, `<${blockSelect.value}>`);
      syncHiddenContent();
      updateMetricsAndPreview();
    });
  }

  document.querySelectorAll("[data-rte-action]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const action = btn.dataset.rteAction;
      if (action === "link") openLinkModal();
      else if (action === "image") openImageModal();
      else if (action === "divider") insertHtmlAtCursor(BLOCK_SNIPPETS.divider);
      else if (action === "highlight") {
        const sel = window.getSelection();
        const text = sel ? sel.toString() : "";
        if (text) {
          insertHtmlAtCursor(`<span class="ed-highlight">${escapeHtml(text)}</span>`);
        }
      }
    });
  });

  const updateToolbarActiveStates = () => {
    ["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList"].forEach((cmd) => {
      const btn = document.querySelector(`[data-rte-cmd="${cmd}"]`);
      if (btn) {
        try {
          const active = document.queryCommandState(cmd);
          btn.classList.toggle("is-active", active);
          btn.setAttribute("aria-pressed", active ? "true" : "false");
        } catch {
          // Ignore unsupported state queries
        }
      }
    });
  };

  document.addEventListener("selectionchange", () => {
    if (document.activeElement === editor) {
      saveSelection();
      updateToolbarActiveStates();
    }
  });

  // Insert block helper
  const triggerBlockInsert = (type) => {
    if (type === "image") {
      openImageModal();
      return;
    }
    const snippet = BLOCK_SNIPPETS[type];
    if (snippet) {
      insertHtmlAtCursor(snippet);
      announce(`Inserted ${type} block`);
    }
  };

  // Widget cards: click + drag & drop
  document.querySelectorAll("[data-block-type]").forEach((card) => {
    card.addEventListener("click", () => triggerBlockInsert(card.dataset.blockType));
    card.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", card.dataset.blockType || "");
    });
  });

  document.querySelectorAll("[data-quick-block]").forEach((btn) => {
    btn.addEventListener("click", () => triggerBlockInsert(btn.dataset.quickBlock));
  });

  editor.addEventListener("dragover", (e) => {
    e.preventDefault();
    editor.classList.add("is-drag-over");
  });

  editor.addEventListener("dragleave", () => {
    editor.classList.remove("is-drag-over");
  });

  editor.addEventListener("drop", (e) => {
    const blockType = e.dataTransfer?.getData("text/plain");
    editor.classList.remove("is-drag-over");
    if (blockType && (blockType === "image" || BLOCK_SNIPPETS[blockType])) {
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
    if (miniTitle && titleInput) miniTitle.textContent = titleInput.value.trim() || "Your Editorial Headline";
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
      syncHiddenContent();
      document.getElementById("previewCategoryBadge").textContent = categorySelect?.value || "Fashion";
      document.getElementById("previewTitle").textContent = titleInput?.value.trim() || "Untitled Story";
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
      syncHiddenContent();
      const titleOk = Boolean(titleInput?.value.trim());
      const catOk = Boolean(categorySelect?.value.trim());
      const bodyOk = plainTextFromEditor().length > 0;

      if (!titleOk || !catOk || !bodyOk) {
        e.preventDefault();
        e.stopPropagation();
        titleInput?.setAttribute("aria-invalid", titleOk ? "false" : "true");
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
        if (!titleOk) titleInput?.focus();
        else if (!catOk) categorySelect?.focus();
        else editor.focus();
      } else {
        titleInput?.removeAttribute("aria-invalid");
        categorySelect?.removeAttribute("aria-invalid");
        editor.removeAttribute("aria-invalid");
      }
    },
    true,
  );
});
