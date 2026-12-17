document.addEventListener("DOMContentLoaded", () => {
  const GMAIL_REGEX = /^[^\s@]+@gmail\.com$/i;

  // Automatic CSRF token injection for all POST forms and fetch() requests
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute("content") || "" : "";

  const ensureFormCsrfInput = (form) => {
    if (!csrfToken || !form) return;
    const method = (form.getAttribute("method") || "GET").toUpperCase();
    if (method === "GET") return;
    let input = form.querySelector('input[name="_csrf"]');
    if (!input) {
      input = document.createElement("input");
      input.type = "hidden";
      input.name = "_csrf";
      form.appendChild(input);
    }
    input.value = csrfToken;
  };

  if (csrfToken) {
    document.querySelectorAll("form").forEach(ensureFormCsrfInput);
    document.addEventListener("submit", (event) => {
      if (event.target && event.target.tagName === "FORM") {
        ensureFormCsrfInput(event.target);
      }
    }, true);

    if (typeof window.fetch === "function") {
      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init = {}) => {
        const method = (init.method || "GET").toUpperCase();
        if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
          const headers = new Headers(init.headers || {});
          if (!headers.has("X-CSRF-Token")) {
            headers.set("X-CSRF-Token", csrfToken);
          }
          init = { ...init, headers };
        }
        return originalFetch(input, init);
      };
    }
  }

  // Light / Dark Theme + Multi-Color Accent Switcher
  const THEME_MODE_KEY = "blog_theme_mode_v1";
  const THEME_ACCENT_KEY = "blog_theme_accent_v1";
  const THEME_CUSTOM_KEY = "blog_theme_custom_v1";
  const themeModeBtns = document.querySelectorAll("[data-theme-mode-btn]");
  const swatchBtns = document.querySelectorAll("[data-accent-choice]");
  const customPicker = document.getElementById("customAccentPicker");
  const resetThemeBtn = document.getElementById("resetThemeBtn");
  const themeNavIcon = document.getElementById("themeModeNavIcon");

  const applyThemeState = (mode, accent, customHex) => {
    const safeMode = mode === "dark" ? "dark" : "light";
    const safeAccent = accent || "rose";
    const root = document.documentElement;
    root.setAttribute("data-theme", safeMode);
    root.setAttribute("data-bs-theme", safeMode);

    if (safeAccent === "custom" && /^#[0-9a-f]{6}$/i.test(customHex || "")) {
      root.setAttribute("data-accent", "custom");
      root.style.setProperty("--brand-rose", customHex);
      if (customPicker) customPicker.value = customHex;
    } else {
      root.setAttribute("data-accent", safeAccent);
      root.style.removeProperty("--brand-rose");
    }

    try {
      window.localStorage.setItem(THEME_MODE_KEY, safeMode);
      window.localStorage.setItem(THEME_ACCENT_KEY, safeAccent);
      if (safeAccent === "custom" && customHex) {
        window.localStorage.setItem(THEME_CUSTOM_KEY, customHex);
      }
    } catch {
      // Ignore storage quota errors
    }

    if (themeNavIcon) {
      themeNavIcon.className =
        safeMode === "dark"
          ? "bi bi-moon-stars-fill text-brand-rose"
          : "bi bi-sun-fill text-brand-rose";
    }

    themeModeBtns.forEach((btn) => {
      const active = btn.dataset.themeModeBtn === safeMode;
      btn.classList.toggle("btn-brand-rose", active);
      btn.classList.toggle("btn-light", !active);
    });

    swatchBtns.forEach((btn) => {
      const active = btn.dataset.accentChoice === safeAccent;
      btn.classList.toggle("is-active", active);
      btn.innerHTML = active ? '<i class="bi bi-check2" aria-hidden="true"></i>' : "";
      if (active && customPicker && btn.dataset.accentHex) {
        customPicker.value = btn.dataset.accentHex;
      }
    });
  };

  let initMode = "light";
  let initAccent = "rose";
  let initCustom = "";
  try {
    initMode = window.localStorage.getItem(THEME_MODE_KEY) === "dark" ? "dark" : "light";
    initAccent = window.localStorage.getItem(THEME_ACCENT_KEY) || "rose";
    initCustom = window.localStorage.getItem(THEME_CUSTOM_KEY) || "";
  } catch {
    // Use defaults
  }
  applyThemeState(initMode, initAccent, initCustom);

  themeModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const currentAccent = document.documentElement.getAttribute("data-accent") || "rose";
      const currentCustom = customPicker ? customPicker.value : "";
      applyThemeState(btn.dataset.themeModeBtn, currentAccent, currentCustom);
    });
  });

  swatchBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const currentMode = document.documentElement.getAttribute("data-theme") || "light";
      applyThemeState(currentMode, btn.dataset.accentChoice, "");
    });
  });

  if (customPicker) {
    customPicker.addEventListener("input", () => {
      const currentMode = document.documentElement.getAttribute("data-theme") || "light";
      applyThemeState(currentMode, "custom", customPicker.value);
    });
  }

  if (resetThemeBtn) {
    resetThemeBtn.addEventListener("click", () => {
      try {
        window.localStorage.removeItem(THEME_CUSTOM_KEY);
      } catch {
        // Ignore storage errors
      }
      applyThemeState("light", "rose", "");
    });
  }

  // Prevent browser autofill on marked inputs and unlock seamlessly on focus/click
  document.querySelectorAll("[data-no-autofill]").forEach((input) => {
    const unlock = () => {
      if (input.hasAttribute("readonly")) {
        input.removeAttribute("readonly");
      }
    };
    input.addEventListener("focus", unlock, { once: true });
    input.addEventListener("pointerdown", unlock, { once: true });
  });

  // Facebook-style floating icon + label sync (without placeholders)
  document.querySelectorAll(".fb-field").forEach((field) => {
    const input = field.querySelector(".fb-field-input");
    if (!input) return;

    const syncFilled = () => {
      field.classList.toggle("is-filled", input.value.trim().length > 0);
    };

    syncFilled();
    input.addEventListener("input", syncFilled);
    input.addEventListener("change", syncFilled);
    input.addEventListener("blur", syncFilled);
  });

  // Live preview of Image URL inside the Register person avatar frame
  const avatarUrlInput = document.querySelector("[data-avatar-url-input]");
  const avatarPreview = document.getElementById("registerAvatarPreview");
  const avatarIcon = document.getElementById("registerAvatarIcon");

  if (avatarUrlInput && avatarPreview && avatarIcon) {
    const updateAvatarPreview = () => {
      const val = avatarUrlInput.value.trim();
      if (val && (val.startsWith("http://") || val.startsWith("https://"))) {
        avatarPreview.src = val;
        avatarPreview.classList.remove("d-none");
        avatarIcon.classList.add("d-none");
      } else {
        avatarPreview.classList.add("d-none");
        avatarIcon.classList.remove("d-none");
      }
    };

    avatarPreview.addEventListener("error", () => {
      avatarPreview.classList.add("d-none");
      avatarIcon.classList.remove("d-none");
    });

    avatarUrlInput.addEventListener("input", updateAvatarPreview);
    updateAvatarPreview();
  }

  // Live preview of Image URL on Create Post page
  const postImageInput = document.querySelector("[data-post-image-input]");
  const postImageWrap = document.getElementById("postImagePreviewWrap");
  const postImagePreview = document.getElementById("postImagePreview");
  const postImageError = document.getElementById("postImageError");
  const createPostForm = document.querySelector("[data-create-post-form]");
  let isPostImageBroken = false;

  if (postImageInput && postImageWrap && postImagePreview) {
    const updatePostImagePreview = () => {
      const val = postImageInput.value.trim();
      isPostImageBroken = false;
      if (postImageError) {
        postImageError.classList.add("d-none");
        postImageError.textContent = "";
      }

      if (
        val &&
        (val.startsWith("http://") ||
          val.startsWith("https://") ||
          val.startsWith("data:image/") ||
          val.startsWith("/images/"))
      ) {
        postImagePreview.src = val;
        postImageWrap.classList.remove("d-none");
      } else {
        postImageWrap.classList.add("d-none");
      }
    };

    postImagePreview.addEventListener("load", () => {
      isPostImageBroken = false;
    });

    postImagePreview.addEventListener("error", () => {
      postImageWrap.classList.add("d-none");
      isPostImageBroken = true;
      if (postImageError && postImageInput.value.trim()) {
        postImageError.textContent =
          "This URL cannot be loaded directly (many download/webpage links like pixabay.com/images/download/ block embedding). Use 'Upload Photo', right-click the image and choose 'Copy image address', or pick a Quick sample.";
        postImageError.classList.remove("d-none");
      }
    });

    const postImageFileInput = document.querySelector("[data-post-image-file]");
    if (postImageFileInput) {
      postImageFileInput.addEventListener("change", () => {
        const file = postImageFileInput.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const maxDim = 1200;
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
              postImageInput.value = canvas.toDataURL("image/jpeg", 0.85);
            } else {
              postImageInput.value = String(reader.result || "");
            }
            updatePostImagePreview();
          };
          img.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
      });
    }

    document.querySelectorAll("[data-sample-img]").forEach((btn) => {
      btn.addEventListener("click", () => {
        postImageInput.value = btn.dataset.sampleImg || "";
        updatePostImagePreview();
      });
    });

    if (createPostForm) {
      createPostForm.addEventListener("submit", (event) => {
        if (isPostImageBroken && postImageInput.value.trim()) {
          event.preventDefault();
          postImageInput.focus();
        }
      });
    }

    postImageInput.addEventListener("input", updatePostImagePreview);
    updatePostImagePreview();
  }

  // Live preview & dirty tracking for Profile Photo URL and Cover Photo URL inside Edit Profile Details
  document.querySelectorAll("[data-edit-profile-img]").forEach((input) => {
    const kind = input.dataset.editProfileImg;
    const modifiedInput = document.querySelector(`[data-url-modified="${kind}"]`);
    const wrap = document.getElementById(
      kind === "cover" ? "editCoverPreviewWrap" : "editAvatarPreviewWrap",
    );
    const img = document.getElementById(
      kind === "cover" ? "editCoverPreview" : "editAvatarPreview",
    );
    const errEl = document.getElementById(
      kind === "cover" ? "editCoverError" : "editAvatarError",
    );
    if (!wrap || !img) return;

    const syncPreview = () => {
      if (modifiedInput) {
        modifiedInput.value = "true";
      }
      if (errEl) {
        errEl.classList.add("d-none");
        errEl.textContent = "";
      }
      const val = input.value.trim();
      if (
        val &&
        (val.startsWith("http://") ||
          val.startsWith("https://") ||
          val.startsWith("data:image/") ||
          val.startsWith("/images/"))
      ) {
        img.src = val;
        wrap.classList.remove("d-none");
      } else {
        wrap.classList.add("d-none");
      }
    };

    img.addEventListener("error", () => {
      wrap.classList.add("d-none");
      if (errEl && input.value.trim()) {
        errEl.textContent =
          "Could not preview this URL directly (some sites like Pixabay block external hotlinking/download links). Try downloading the image and using Upload Photo instead.";
        errEl.classList.remove("d-none");
      }
    });
    input.addEventListener("input", syncPreview);
  });

  // Click-to-upload Profile & Cover Photos (opens file picker only when Upload Photo menu item is clicked)
  const autoPhotoForm = document.getElementById("autoPhotoSubmitForm");
  const autoPhotoTarget = document.getElementById("autoPhotoTarget");
  const autoPhotoUrl = document.getElementById("autoPhotoUrl");

  document.querySelectorAll("[data-trigger-photo-upload]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.triggerPhotoUpload;
      const hiddenInput = document.querySelector(`[data-hidden-photo-input="${kind}"]`);
      if (hiddenInput) hiddenInput.click();
    });
  });

  document.querySelectorAll("[data-hidden-photo-input]").forEach((fileInput) => {
    const kind = fileInput.dataset.hiddenPhotoInput;
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (!file || !autoPhotoForm || !autoPhotoTarget || !autoPhotoUrl) return;

      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = kind === "cover" ? 1400 : 600;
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
          const dataUrl = ctx ? (ctx.drawImage(img, 0, 0, width, height), canvas.toDataURL("image/jpeg", 0.85)) : String(reader.result || "");
          autoPhotoTarget.value = kind === "cover" ? "coverUrl" : "avatarUrl";
          autoPhotoUrl.value = dataUrl;
          autoPhotoForm.submit();
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  });

  // Client-side "Successful!" Toast Helper
  const successToastEl = document.getElementById("clientSuccessToast");
  const successToastText = document.getElementById("clientSuccessToastText");
  let successToastTimer = null;
  const showClientSuccess = (msg = "Successful!") => {
    if (!successToastEl || !successToastText) return;
    successToastText.textContent = msg;
    successToastEl.classList.remove("d-none");
    if (successToastTimer) clearTimeout(successToastTimer);
    successToastTimer = setTimeout(() => {
      successToastEl.classList.add("d-none");
    }, 2600);
  };

  // Universal "Are you sure? -> Sure -> Successful!" Confirmation Modal
  const HIDDEN_POSTS_KEY = "blog_hidden_posts_v1";
  const getHiddenPostIds = () => {
    try {
      const raw = window.sessionStorage.getItem(HIDDEN_POSTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const hidePostCardsById = (postId) => {
    document.querySelectorAll(`[data-post-card="${postId}"]`).forEach((card) => {
      const colWrapper = card.parentElement;
      if (colWrapper && colWrapper.className.includes("col-")) {
        colWrapper.classList.add("d-none");
      } else {
        card.classList.add("d-none");
      }
    });
  };
  getHiddenPostIds().forEach(hidePostCardsById);

  const confirmModalEl = document.getElementById("confirmDeleteModal");
  const confirmMsgEl = document.getElementById("confirmDeleteMessage");
  const confirmSubmitBtn = document.getElementById("confirmDeleteSubmitBtn");
  let pendingConfirmCallback = null;

  if (confirmModalEl && window.bootstrap) {
    const confirmModal = new window.bootstrap.Modal(confirmModalEl);

    document
      .querySelectorAll("form[data-confirm-delete], form[data-confirm-action]")
      .forEach((form) => {
        form.addEventListener("submit", (event) => {
          if (form.dataset.confirmed === "true") return;
          event.preventDefault();
          pendingConfirmCallback = () => {
            form.dataset.confirmed = "true";
            form.submit();
          };
          if (confirmMsgEl) {
            confirmMsgEl.textContent =
              form.dataset.confirmMessage || "Are you sure you want to continue?";
          }
          confirmModal.show();
        });
      });

    document.querySelectorAll("[data-hide-post-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const postId = btn.dataset.hidePostBtn;
        if (!postId) return;
        pendingConfirmCallback = () => {
          const next = [...new Set([...getHiddenPostIds(), String(postId)])];
          try {
            window.sessionStorage.setItem(HIDDEN_POSTS_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
          hidePostCardsById(postId);
          showClientSuccess("Successful! Post removed from your view.");
        };
        if (confirmMsgEl) {
          confirmMsgEl.textContent = "Are you sure you want to remove this post from your view?";
        }
        confirmModal.show();
      });
    });

    if (confirmSubmitBtn) {
      confirmSubmitBtn.addEventListener("click", () => {
        if (!pendingConfirmCallback) return;
        const fn = pendingConfirmCallback;
        pendingConfirmCallback = null;
        confirmModal.hide();
        fn();
      });
    }
  }

  // Auto-expand Story textarea so all written text remains visible
  const storyTextarea = document.querySelector("[data-story-textarea]");
  if (storyTextarea) {
    const autoResizeStory = () => {
      storyTextarea.style.height = "auto";
      storyTextarea.style.height = `${Math.max(storyTextarea.scrollHeight, 180)}px`;
    };
    storyTextarea.addEventListener("input", autoResizeStory);
    autoResizeStory();
  }

  // Password masking + eye / eye-slash toggle (avoids Chrome password manager popup)
  const supportsTextSecurity =
    typeof window.CSS !== "undefined" &&
    typeof window.CSS.supports === "function" &&
    (window.CSS.supports("-webkit-text-security", "disc") ||
      window.CSS.supports("text-security", "disc"));

  document.querySelectorAll("[data-password-input]").forEach((input) => {
    if (!supportsTextSecurity && input.dataset.passwordMasked === "true") {
      input.type = "password";
    }
    const blockClipboardWhileMasked = (event) => {
      if (input.dataset.passwordMasked === "true") {
        event.preventDefault();
      }
    };
    input.addEventListener("copy", blockClipboardWhileMasked);
    input.addEventListener("cut", blockClipboardWhileMasked);
  });

  document.querySelectorAll("[data-toggle-password]").forEach((toggleBtn) => {
    toggleBtn.addEventListener("click", () => {
      const targetId = toggleBtn.dataset.target;
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;

      const isHidden =
        input.dataset.passwordMasked === "true" || input.type === "password";

      if (supportsTextSecurity) {
        input.type = "text";
        input.dataset.passwordMasked = isHidden ? "false" : "true";
        input.classList.toggle("fb-password-masked", !isHidden);
      } else {
        input.type = isHidden ? "text" : "password";
        input.dataset.passwordMasked = isHidden ? "false" : "true";
      }

      const icon = toggleBtn.querySelector("i");
      if (icon) {
        icon.className = isHidden ? "bi bi-eye" : "bi bi-eye-slash";
      }
      toggleBtn.setAttribute(
        "aria-label",
        isHidden ? "Hide password" : "Show password",
      );
    });
  });

  // Clear any previously stored login suggestions so users always fill Gmail & password themselves
  try {
    window.localStorage.removeItem("blog_saved_accounts_v1");
    window.sessionStorage.removeItem("blog_pending_saved_account_v1");
  } catch {
    // Ignore storage access issues
  }

  // Client-side validation for auth forms
  document.querySelectorAll("[data-auth-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      const errorBox = form.querySelector("[data-form-error]");
      const avatarInput = form.querySelector("[data-avatar-url-input]");
      const usernameInput = form.querySelector("[data-username-input]");
      const gmailInput = form.querySelector("[data-gmail-input]");
      const passwordInput = form.querySelector("[data-password-input]");
      const termsCheckbox = form.querySelector("[data-terms-checkbox]");

      let message = "";

      if (avatarInput && avatarInput.value.trim()) {
        try {
          const parsed = new URL(avatarInput.value.trim());
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            message = "Image URL must start with http:// or https://.";
          }
        } catch {
          message = "Please enter a valid website image URL.";
        }
      }

      if (!message && usernameInput && usernameInput.value.trim().length < 2) {
        message = "Name must be at least 2 characters long.";
      } else if (!message && gmailInput && !GMAIL_REGEX.test(gmailInput.value.trim())) {
        message = "Email must include @ and gmail.com (e.g. name@gmail.com).";
      } else if (!message && passwordInput && passwordInput.value.length < 6) {
        message = "Password must be at least 6 characters long.";
      } else if (!message && termsCheckbox && !termsCheckbox.checked) {
        message = "Please accept the Terms of Service & Privacy Policy.";
      }

      if (message) {
        event.preventDefault();
        if (errorBox) {
          errorBox.textContent = message;
          errorBox.classList.remove("d-none");
        }
      } else if (errorBox) {
        errorBox.classList.add("d-none");
      }
    });
  });

  // Post Love (AJAX toggle with fallback & double-click guard)
  document.querySelectorAll("form[data-like-post-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      if (!window.fetch) return;
      event.preventDefault();
      if (form.dataset.submitting === "true") return;
      form.dataset.submitting = "true";
      const submitBtn = form.querySelector("button[type='submit']");
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await window.fetch(form.action, {
          method: "POST",
          headers: { Accept: "application/json" },
        });
        if (res.status === 401) {
          showLoginRequired();
          return;
        }
        if (res.redirected) {
          window.location.href = res.url;
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.ok) return;

        document.querySelectorAll(`form[data-like-post-form][action="${form.getAttribute("action")}"]`).forEach((matchingForm) => {
          const btn = matchingForm.querySelector("button");
          const icon = matchingForm.querySelector("[data-like-icon]");
          const countEl = matchingForm.querySelector("[data-like-count]");
          if (btn) btn.classList.toggle("is-loved", Boolean(data.liked));
          if (icon) {
            icon.className = data.liked ? "bi bi-heart-fill text-brand-rose" : "bi bi-heart";
          }
          if (countEl) {
            countEl.textContent = String(data.likesCount || 0);
            countEl.classList.toggle("d-none", !(data.likesCount > 0));
          }
        });
      } catch {
        form.submit();
      } finally {
        form.dataset.submitting = "false";
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  });

  // Post Save (AJAX toggle with fallback & double-click guard)
  document.querySelectorAll("form[data-save-post-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      if (!window.fetch) return;
      event.preventDefault();
      if (form.dataset.submitting === "true") return;
      form.dataset.submitting = "true";
      const submitBtn = form.querySelector("button[type='submit']");
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await window.fetch(form.action, {
          method: "POST",
          headers: { Accept: "application/json" },
        });
        if (res.status === 401) {
          showLoginRequired();
          return;
        }
        if (res.redirected) {
          window.location.href = res.url;
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.ok) return;

        const isSaved = Boolean(data.saved);
        const triggerBtn = form.querySelector("button");
        const toastMsg = isSaved
          ? triggerBtn?.dataset.savedToast || "Post saved!"
          : triggerBtn?.dataset.unsavedToast || "Removed from saved posts.";

        document
          .querySelectorAll(`form[data-save-post-form][action="${form.getAttribute("action")}"]`)
          .forEach((matchingForm) => {
            const btn = matchingForm.querySelector("button");
            const icon = matchingForm.querySelector("[data-save-icon]");
            const textEl = matchingForm.querySelector("[data-save-text]");
            const saveLabel = btn?.dataset.saveLabel || "Save";
            const savedLabel = btn?.dataset.savedLabel || "Saved";
            if (btn) {
              btn.classList.toggle("is-saved", isSaved);
              btn.setAttribute("aria-label", isSaved ? savedLabel : saveLabel);
            }
            if (icon) {
              icon.className = isSaved ? "bi bi-bookmark-fill text-brand-rose" : "bi bi-bookmark";
            }
            if (textEl) {
              textEl.textContent = isSaved ? savedLabel : saveLabel;
            }
          });

        showClientSuccess(toastMsg);

        // If on the Saved Posts page and user unsaved a post, remove its card cleanly
        const savedPage = document.querySelector("[data-saved-posts-page]");
        if (savedPage && !isSaved) {
          const card = form.closest("[data-post-card]");
          if (card) card.remove();
          const remaining = savedPage.querySelectorAll("[data-post-card]").length;
          const countEl = savedPage.querySelector("[data-saved-posts-count]");
          if (countEl) countEl.textContent = String(remaining);
          if (remaining === 0) {
            window.location.reload();
          }
        }
      } catch {
        form.submit();
      } finally {
        form.dataset.submitting = "false";
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  });

  // Prevent accidental double-submissions on standard POST forms (create/edit/auth)
  document.querySelectorAll("form[data-create-post-form], form[data-auth-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (event.defaultPrevented) return;
      const btn = form.querySelector('button[type="submit"]');
      if (btn && !btn.disabled) {
        btn.disabled = true;
        btn.setAttribute("aria-busy", "true");
      }
    });
  });

  // Login Required gate for guests (Follow / Love / Share / Repost / Report)
  const loginRequiredModalEl = document.getElementById("loginRequiredModal");
  const showLoginRequired = () => {
    if (loginRequiredModalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(loginRequiredModalEl).show();
    } else {
      window.location.href = "/auth/login";
    }
  };
  document.addEventListener("click", (event) => {
    const gateBtn = event.target.closest ? event.target.closest("[data-require-login]") : null;
    if (!gateBtn) return;
    event.preventDefault();
    showLoginRequired();
  });

  // Share Modal: post preview -> pick app -> confirm "Share to <App>" -> really shares
  const shareModalEl = document.getElementById("sharePostModal");
  const shareI18n = document.getElementById("shareI18n")?.dataset || {};
  const shareTitleEl = document.getElementById("shareModalPostTitle");
  const shareUrlInput = document.getElementById("shareModalUrlInput");
  const shareCopyBtn = document.getElementById("shareModalCopyBtn");
  const sharePreviewImg = document.getElementById("sharePreviewImg");
  const sharePreviewExcerpt = document.getElementById("sharePreviewExcerpt");
  const sharePreviewAuthor = document.getElementById("sharePreviewAuthor");
  const sharePreviewAvatar = document.getElementById("sharePreviewAvatar");
  const sharePreviewDomain = document.getElementById("sharePreviewDomain");
  const shareStepApps = document.getElementById("shareStepApps");
  const shareStepConfirm = document.getElementById("shareStepConfirm");
  const shareBackBtn = document.getElementById("shareBackBtn");
  const shareHeading = document.getElementById("shareModalHeading");
  const shareSubheading = document.getElementById("shareModalSubheading");
  const shareMessageInput = document.getElementById("shareMessageInput");
  const shareAppHint = document.getElementById("shareAppHint");
  const shareConfirmBtn = document.getElementById("shareConfirmBtn");
  const shareConfirmIcon = document.getElementById("shareConfirmIcon");
  const shareConfirmText = document.getElementById("shareConfirmText");
  const shareDownloadImgBtn = document.getElementById("shareDownloadImgBtn");

  const shareState = { url: "", title: "", image: "", app: null, appName: "" };
  const NATIVE_ONLY_APPS = {
    instagram: "https://www.instagram.com/direct/inbox/",
    tiktok: "https://www.tiktok.com/messages",
    youtube: "https://www.youtube.com/",
    more: "",
  };
  const isMobileDevice = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");

  const copySharePayload = async (textToCopy) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        return true;
      }
    } catch {
      // fall back to execCommand below
    }
    const temp = document.createElement("textarea");
    temp.value = textToCopy;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    temp.remove();
    return ok;
  };

  const showShareStep = (step) => {
    const isConfirm = step === "confirm";
    if (shareStepApps) shareStepApps.classList.toggle("d-none", isConfirm);
    if (shareStepConfirm) shareStepConfirm.classList.toggle("d-none", !isConfirm);
    if (shareBackBtn) shareBackBtn.classList.toggle("d-none", !isConfirm);
    if (!isConfirm) {
      if (shareHeading) shareHeading.textContent = shareHeading.dataset.defaultHeading || "Share this Post";
      if (shareSubheading) shareSubheading.textContent = shareSubheading.dataset.defaultSub || "";
    }
  };

  const toAbsoluteUrl = (value) => {
    if (!value) return "";
    if (/^(https?:|data:|blob:)/i.test(value)) return value;
    return `${window.location.origin}${value.startsWith("/") ? "" : "/"}${value}`;
  };

  const fillSharePreview = (btn) => {
    const relUrl = btn.dataset.sharePost || "/";
    shareState.url = `${window.location.origin}${relUrl}`;
    shareState.title = btn.dataset.shareTitle || document.title;
    shareState.image = toAbsoluteUrl(btn.dataset.shareImage || "");

    if (shareTitleEl) shareTitleEl.textContent = shareState.title;
    if (sharePreviewExcerpt) sharePreviewExcerpt.textContent = btn.dataset.shareExcerpt || "";
    if (sharePreviewAuthor) sharePreviewAuthor.textContent = btn.dataset.shareAuthor || "";
    if (sharePreviewAvatar) sharePreviewAvatar.src = btn.dataset.shareAvatar || "/images/avatar-3.jpg";
    if (sharePreviewDomain) sharePreviewDomain.textContent = window.location.host;
    if (sharePreviewImg) {
      if (shareState.image) {
        sharePreviewImg.src = shareState.image;
        sharePreviewImg.alt = shareState.title;
        sharePreviewImg.classList.remove("d-none");
      } else {
        sharePreviewImg.removeAttribute("src");
        sharePreviewImg.classList.add("d-none");
      }
    }
    if (shareUrlInput) shareUrlInput.value = shareState.url;
    if (shareMessageInput) shareMessageInput.value = shareState.title;
  };

  document.querySelectorAll("[data-share-post]").forEach((btn) => {
    btn.addEventListener("click", () => {
      fillSharePreview(btn);
      showShareStep("apps");
      if (shareModalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(shareModalEl).show();
      } else {
        copySharePayload(shareState.url);
        showClientSuccess("Successful! Link copied.");
      }
    });
  });

  const selectShareApp = (appBtn) => {
    shareState.app = appBtn.dataset.shareApp;
    shareState.appName = appBtn.dataset.shareAppName || shareState.app;
    const shareTo = shareI18n.shareTo || "Share to";

    if (shareHeading) shareHeading.textContent = `${shareTo} ${shareState.appName}`;
    if (shareSubheading) shareSubheading.textContent = shareI18n.confirmSub || "";
    if (shareConfirmBtn) shareConfirmBtn.style.background = appBtn.dataset.shareAppBg || "var(--brand-rose)";
    if (shareConfirmIcon) shareConfirmIcon.className = `bi ${appBtn.dataset.shareAppIcon || "bi-share"}`;
    if (shareConfirmText) shareConfirmText.textContent = `${shareTo} ${shareState.appName}`;

    const isNativeOnly = Object.prototype.hasOwnProperty.call(NATIVE_ONLY_APPS, shareState.app);
    if (shareAppHint) {
      if (isNativeOnly && shareState.app !== "more") {
        shareAppHint.textContent = `${shareState.appName} ${shareI18n.hintNative || ""}`;
        shareAppHint.classList.remove("d-none");
      } else {
        shareAppHint.classList.add("d-none");
      }
    }
    if (shareDownloadImgBtn) {
      const showDownload = isNativeOnly && Boolean(shareState.image) && !shareState.image.startsWith("blob:");
      shareDownloadImgBtn.classList.toggle("d-none", !showDownload);
      if (showDownload) shareDownloadImgBtn.href = shareState.image;
    }
    showShareStep("confirm");
  };

  document.querySelectorAll("[data-share-app]").forEach((appBtn) => {
    appBtn.addEventListener("click", (event) => {
      event.preventDefault();
      selectShareApp(appBtn);
    });
  });

  if (shareBackBtn) {
    shareBackBtn.addEventListener("click", () => showShareStep("apps"));
  }

  const openShareWindow = (url) => {
    const popup = window.open(url, "_blank", "width=680,height=680,noopener");
    if (!popup) window.location.href = url;
  };

  const tryNativeShare = async (message) => {
    if (!navigator.share) return false;
    const payload = { title: shareState.title, text: message, url: shareState.url };
    try {
      // Attach the post image as a file when possible (Instagram / TikTok accept images)
      if (shareState.image && navigator.canShare && !shareState.image.startsWith("blob:")) {
        const response = await fetch(shareState.image, { mode: "cors" });
        if (response.ok) {
          const blob = await response.blob();
          const ext = (blob.type.split("/")[1] || "jpg").split("+")[0];
          const file = new File([blob], `post.${ext}`, { type: blob.type || "image/jpeg" });
          if (navigator.canShare({ files: [file] })) payload.files = [file];
        }
      }
    } catch {
      // image could not be attached (CORS) - share link + text only
    }
    try {
      await navigator.share(payload);
      return true;
    } catch (error) {
      return error && error.name === "AbortError" ? "aborted" : false;
    }
  };

  const closeShareModal = () => {
    if (shareModalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(shareModalEl).hide();
    }
  };

  if (shareConfirmBtn) {
    shareConfirmBtn.addEventListener("click", async () => {
      const app = shareState.app;
      const message = (shareMessageInput?.value || shareState.title).trim();
      const u = encodeURIComponent(shareState.url);
      const m = encodeURIComponent(message);
      const withLink = encodeURIComponent(`${message}\n${shareState.url}`);
      const openedMsg = shareI18n.openedOk || "Successful! Share window opened.";

      const intentUrls = {
        facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
        x: `https://twitter.com/intent/tweet?text=${m}&url=${u}`,
        telegram: `https://t.me/share/url?url=${u}&text=${m}`,
        whatsapp: `https://api.whatsapp.com/send?text=${withLink}`,
        linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
        email: `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(shareState.title)}&body=${withLink}`,
      };

      if (intentUrls[app]) {
        openShareWindow(intentUrls[app]);
        showClientSuccess(openedMsg);
        closeShareModal();
        return;
      }

      if (app === "viber") {
        window.location.href = `viber://forward?text=${withLink}`;
        showClientSuccess(openedMsg);
        closeShareModal();
        return;
      }

      if (app === "messenger") {
        if (isMobileDevice()) {
          window.location.href = `fb-messenger://share/?link=${u}`;
        } else {
          await copySharePayload(`${message}\n${shareState.url}`);
          openShareWindow("https://www.messenger.com/");
          showClientSuccess(shareI18n.hintCopied || "Link copied!");
        }
        closeShareModal();
        return;
      }

      // Instagram / TikTok / YouTube / More: native share sheet (phones) or copy + open app (computers)
      if (navigator.share) {
        const result = await tryNativeShare(message);
        if (result === true) {
          showClientSuccess(shareI18n.sharedOk || "Successful! Shared.");
          closeShareModal();
          return;
        }
        if (result === "aborted") return;
      }
      await copySharePayload(`${message}\n${shareState.url}`);
      const appHome = NATIVE_ONLY_APPS[app];
      if (appHome) openShareWindow(appHome);
      showClientSuccess(shareI18n.hintCopied || "Link copied!");
    });
  }

  if (shareCopyBtn) {
    shareCopyBtn.addEventListener("click", async () => {
      await copySharePayload(shareState.url);
      const msg = shareCopyBtn.dataset.successMsg || "Successful! Link copied & ready to share.";
      showClientSuccess(msg);
    });
  }

  // Clear search ("X") button inside navbar search box
  const desktopClearBtn = document.getElementById("clearSearchBtn");
  const allClearBtns = [
    ...(desktopClearBtn ? [desktopClearBtn] : []),
    ...document.querySelectorAll("[data-clear-search]"),
  ];

  allClearBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const form = btn.closest("form");
      const input = form ? form.querySelector("input[name='q']") : null;
      if (input) {
        input.value = "";
        input.focus();
      }
      const params = new URLSearchParams(window.location.search);
      if (params.has("q")) {
        params.delete("q");
        const nextQuery = params.toString();
        window.location.href = nextQuery
          ? `${window.location.pathname}?${nextQuery}`
          : window.location.pathname;
      }
    });
  });

  // Keep Notification dropdown box open until the user clicks its own Close (×) button or bell icon
  const notiBellBtnEl = document.getElementById("notiBellBtn");
  const notiBellMenuEl = document.getElementById("notiBellMenu");
  const closeNotiBoxBtn = document.getElementById("closeNotiBoxBtn");
  if (notiBellMenuEl) {
    notiBellMenuEl.addEventListener("click", (event) => {
      event.stopPropagation();
    });
  }
  if (closeNotiBoxBtn && notiBellBtnEl) {
    closeNotiBoxBtn.addEventListener("click", () => {
      if (window.bootstrap) {
        window.bootstrap.Dropdown.getOrCreateInstance(notiBellBtnEl).hide();
      } else if (notiBellMenuEl) {
        notiBellMenuEl.classList.remove("show");
      }
    });
  }

  // Dismiss / Delete individual Notification item (× button)
  // Uses event delegation so back-filled items (6th, 7th ... sliding into the bell preview) also work.
  document.addEventListener("submit", async (event) => {
    const form = event.target.closest ? event.target.closest("form[data-delete-noti-form]") : null;
    if (!form) return;
    {
      event.preventDefault();
      event.stopPropagation();

      const actionUrl = form.getAttribute("action");
      const itemEl = form.closest("[data-noti-item]");
      const notiId = itemEl ? itemEl.getAttribute("data-noti-item") : null;
      const submitBtn = form.querySelector("button");
      if (submitBtn) submitBtn.disabled = true;

      try {
        const response = await fetch(actionUrl, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        });
        if (!response.ok) throw new Error("Delete failed");
        const data = await response.json();

        if (notiId) {
          document.querySelectorAll(`[data-noti-item="${notiId}"]`).forEach((el) => el.remove());
        } else if (itemEl) {
          itemEl.remove();
        }

        // Update bell unread badge & icon
        const unreadBadge = document.getElementById("notiUnreadBadge");
        const bellIcon = document.getElementById("notiBellIcon");
        const markAllForm = document.getElementById("notiMarkAllReadForm");
        if (typeof data.unreadCount === "number") {
          if (data.unreadCount <= 0) {
            if (unreadBadge) unreadBadge.remove();
            if (bellIcon) bellIcon.className = "bi bi-bell";
            if (markAllForm) markAllForm.remove();
          } else if (unreadBadge) {
            unreadBadge.textContent = data.unreadCount > 99 ? "99+" : String(data.unreadCount);
          }
        }

        // Update dropdown list / View all footer / empty state
        let dropdownList = document.getElementById("notiDropdownList");
        const emptyState = document.getElementById("notiEmptyState");
        const viewAllFooter = document.getElementById("notiViewAllFooter");
        const viewAllCount = document.getElementById("viewAllNotiCount");
        const moreHint = document.getElementById("notiMoreHint");
        const moreCount = document.getElementById("notiMoreCount");
        const previewLimit = typeof data.previewLimit === "number" ? data.previewLimit : 5;

        // Back-fill: the next older notification slides up into the 5-item bell preview
        if (
          dropdownList &&
          data.backfillId &&
          data.backfillHtml &&
          dropdownList.querySelectorAll("[data-noti-item]").length < previewLimit &&
          !dropdownList.querySelector(`[data-noti-item="${data.backfillId}"]`)
        ) {
          dropdownList.insertAdjacentHTML("beforeend", data.backfillHtml);
        }

        const remainingDropdownItems = dropdownList
          ? dropdownList.querySelectorAll("[data-noti-item]").length
          : 0;

        if (typeof data.totalCount === "number") {
          const hiddenCount = Math.max(data.totalCount - remainingDropdownItems, 0);
          if (viewAllCount) {
            viewAllCount.textContent = `(${data.totalCount})`;
            viewAllCount.classList.toggle("d-none", hiddenCount === 0);
          }
          if (moreHint && moreCount) {
            moreCount.textContent = String(hiddenCount);
            moreHint.classList.toggle("d-none", hiddenCount === 0);
          }
          if (data.totalCount === 0) {
            if (dropdownList) dropdownList.remove();
            dropdownList = null;
            if (viewAllFooter) viewAllFooter.classList.add("d-none");
            if (emptyState) emptyState.classList.remove("d-none");
          }
        }

        // Update /notifications full page counters if currently on that page
        const pageList = document.getElementById("pageNotiList");
        const pageEmpty = document.getElementById("pageNotiEmptyState");
        const pageBadge = document.getElementById("pageNotiTotalBadge");
        if (pageList) {
          const remainingPageItems = pageList.querySelectorAll("[data-noti-item]").length;
          if (pageBadge) {
            if (remainingPageItems > 0) {
              pageBadge.textContent = String(remainingPageItems);
            } else {
              pageBadge.remove();
            }
          }
          if (remainingPageItems === 0) {
            pageList.remove();
            if (pageEmpty) pageEmpty.classList.remove("d-none");
          }
        }
      } catch {
        if (submitBtn) submitBtn.disabled = false;
        HTMLFormElement.prototype.submit.call(form);
      }
    }
  });

  // Dismiss / Delete individual Profile Viewer item (× button) via event delegation
  document.addEventListener("submit", async (event) => {
    const form = event.target.closest ? event.target.closest("form[data-delete-profile-view-form]") : null;
    if (!form) return;
    event.preventDefault();
    event.stopPropagation();

    const actionUrl = form.getAttribute("action");
    const rowEl = form.closest("[data-profile-viewer-item]");
    const submitBtn = form.querySelector("button");
    if (submitBtn) submitBtn.disabled = true;

    try {
      const response = await fetch(actionUrl, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });
      if (!response.ok) throw new Error("Delete viewer failed");
      const data = await response.json();

      if (rowEl) rowEl.remove();

      const listEl = document.getElementById("profileViewersList");
      const badgeEl = document.getElementById("profileViewsCountBadge");
      const subtitleEl = document.getElementById("profileViewsSubtitle");
      const emptyEl = document.getElementById("profileViewsEmptyDynamic");
      const remaining =
        typeof data.remainingCount === "number"
          ? data.remainingCount
          : listEl
            ? listEl.querySelectorAll("[data-profile-viewer-item]").length
            : 0;

      if (remaining > 0) {
        if (badgeEl) badgeEl.textContent = String(remaining);
      } else {
        if (badgeEl) badgeEl.remove();
        if (subtitleEl) subtitleEl.remove();
        if (listEl) listEl.remove();
        if (emptyEl) emptyEl.classList.remove("d-none");
      }
    } catch {
      if (submitBtn) submitBtn.disabled = false;
      HTMLFormElement.prototype.submit.call(form);
    }
  });

  // Comments: Reply trigger auto-mentions the comment/reply author (@Name )
  document.addEventListener("click", (event) => {
    const replyBtn = event.target.closest ? event.target.closest("[data-reply-trigger]") : null;
    if (replyBtn) {
      const threadId = replyBtn.dataset.threadId;
      const mentionName = (replyBtn.dataset.mentionName || "").trim();
      const replyForm = threadId ? document.getElementById(`replyBox-${threadId}`) : null;
      if (!replyForm) return;

      replyForm.classList.remove("d-none");
      const replyToInput = replyForm.querySelector("[data-reply-to-input]");
      if (replyToInput && mentionName) {
        replyToInput.value = mentionName;
      }

      const replyInput = replyForm.querySelector("[data-reply-input]");
      if (replyInput) {
        const mentionPrefix = mentionName ? `@${mentionName} ` : "";
        replyInput.value = mentionPrefix;
        replyInput.focus();
        const len = replyInput.value.length;
        try {
          replyInput.setSelectionRange(len, len);
        } catch {
          // ignore selection error on unsupported inputs
        }
      }
      return;
    }

    const cancelBtn = event.target.closest ? event.target.closest("[data-reply-cancel]") : null;
    if (cancelBtn) {
      const replyForm = cancelBtn.closest("[data-reply-form]");
      if (replyForm) replyForm.classList.add("d-none");
      return;
    }

    // Inline Edit toggle for own comments & replies
    const editBtn = event.target.closest ? event.target.closest("[data-edit-comment-trigger]") : null;
    if (editBtn) {
      const commentId = editBtn.dataset.editCommentTrigger;
      const editForm = commentId ? document.getElementById(`editCommentForm-${commentId}`) : null;
      const textEl = commentId ? document.getElementById(`commentText-${commentId}`) : null;
      if (!editForm) return;
      editForm.classList.remove("d-none");
      if (textEl) textEl.classList.add("d-none");
      const input = editForm.querySelector("[data-edit-comment-input]");
      if (input) {
        input.focus();
        const len = input.value.length;
        try {
          input.setSelectionRange(len, len);
        } catch {
          // ignore
        }
      }
      return;
    }

    const editCancelBtn = event.target.closest ? event.target.closest("[data-edit-comment-cancel]") : null;
    if (editCancelBtn) {
      const commentId = editCancelBtn.dataset.editCommentCancel;
      const editForm = commentId ? document.getElementById(`editCommentForm-${commentId}`) : null;
      const textEl = commentId ? document.getElementById(`commentText-${commentId}`) : null;
      if (editForm) editForm.classList.add("d-none");
      if (textEl) textEl.classList.remove("d-none");
    }
  });

  // Comments & Replies: React toggle via AJAX
  document.addEventListener("submit", async (event) => {
    const form = event.target.closest ? event.target.closest("form[data-react-comment-form]") : null;
    if (!form) return;
    event.preventDefault();

    try {
      const res = await fetch(form.getAttribute("action"), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });
      if (res.status === 401) {
        showLoginRequired();
        return;
      }
      if (!res.ok) throw new Error("React failed");
      const data = await res.json();
      if (!data || !data.ok) return;

      const btn = form.querySelector("[data-react-btn]");
      const icon = form.querySelector("[data-react-icon]");
      const countEl = form.querySelector("[data-react-count]");
      if (btn) btn.classList.toggle("is-reacted", Boolean(data.reacted));
      if (icon) {
        icon.className = data.reacted ? "bi bi-heart-fill text-brand-rose" : "bi bi-heart";
      }
      if (countEl) {
        countEl.textContent = String(data.reactionsCount || 0);
        countEl.classList.toggle("d-none", !(data.reactionsCount > 0));
      }
    } catch {
      HTMLFormElement.prototype.submit.call(form);
    }
  });

  // Keyboard "/" shortcut to focus the navbar search input
  const searchInput = document.getElementById("navSearchInput");
  if (searchInput) {
    document.addEventListener("keydown", (event) => {
      const target = event.target;
      const isTyping =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable;

      if (event.key === "/" && !isTyping) {
        event.preventDefault();
        searchInput.focus();
      }
    });
  }

  // Medium-style Settings tabs and inline drawers
  const settingsTabs = document.querySelectorAll("[data-settings-tab]");
  const settingsPanels = document.querySelectorAll("[data-settings-panel]");
  if (settingsTabs.length > 0 && settingsPanels.length > 0) {
    const activateSettingsTab = (tabName) => {
      settingsTabs.forEach((btn) => {
        const isActive = btn.dataset.settingsTab === tabName;
        btn.classList.toggle("is-active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
      });
      settingsPanels.forEach((panel) => {
        panel.hidden = panel.dataset.settingsPanel !== tabName;
      });
    };

    settingsTabs.forEach((btn) => {
      btn.addEventListener("click", () => activateSettingsTab(btn.dataset.settingsTab));
    });

    const initialTab = window.location.hash === "#privacy"
      ? "privacy"
      : window.location.hash === "#security"
        ? "security"
        : "account";
    activateSettingsTab(initialTab);
  }

  document.querySelectorAll("[data-settings-drawer-toggle]").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const targetId = trigger.dataset.settingsDrawerToggle;
      const drawer = targetId ? document.getElementById(targetId) : null;
      if (!drawer) return;
      const nextHidden = !drawer.hidden;
      drawer.hidden = nextHidden;
      trigger.setAttribute("aria-expanded", String(!nextHidden));
    });
  });
});
