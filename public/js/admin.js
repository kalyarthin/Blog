(() => {
  const THEME_KEY = "admin_console_theme_v1";

  function applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-admin-theme", next);
    document.documentElement.setAttribute("data-bs-theme", next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage errors
    }
    const icon = document.getElementById("admThemeIcon");
    if (icon) {
      icon.className = next === "dark" ? "bi bi-sun-fill" : "bi bi-moon-stars";
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-admin-theme") === "dark" ? "dark" : "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  // Initialize theme icon on load
  const initialTheme = document.documentElement.getAttribute("data-admin-theme") === "dark" ? "dark" : "light";
  applyTheme(initialTheme);

  const themeToggleBtn = document.getElementById("admThemeToggle");
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", toggleTheme);
  }

  // Mobile sidebar drawer
  const sidebar = document.getElementById("admSidebar");
  const backdrop = document.getElementById("admSidebarBackdrop");
  const sidebarToggle = document.getElementById("admSidebarToggle");

  function setSidebarOpen(open) {
    if (!sidebar || !backdrop) return;
    sidebar.classList.toggle("is-open", open);
    backdrop.classList.toggle("is-open", open);
  }

  if (sidebarToggle) {
    sidebarToggle.addEventListener("click", () => setSidebarOpen(true));
  }
  if (backdrop) {
    backdrop.addEventListener("click", () => setSidebarOpen(false));
  }

  // Auto-submit admin filter/sort toolbars when dropdowns or checkboxes change
  document
    .querySelectorAll("form.adm-filter-bar select, form.adm-filter-bar input[type='checkbox']")
    .forEach((control) => {
      control.addEventListener("change", () => {
        const form = control.closest("form.adm-filter-bar");
        if (form) form.submit();
      });
    });

  // Dismissable alerts
  document.querySelectorAll("[data-adm-dismiss-alert]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const alertBox = btn.closest(".adm-alert");
      if (alertBox) alertBox.remove();
    });
  });

  // Password visibility toggle on private login
  document.querySelectorAll("[data-adm-toggle-password]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const inputId = btn.getAttribute("data-adm-toggle-password");
      const input = inputId ? document.getElementById(inputId) : null;
      if (!input) return;
      const isPassword = input.type === "password";
      input.type = isPassword ? "text" : "password";
      const icon = btn.querySelector("i");
      if (icon) {
        icon.className = isPassword ? "bi bi-eye-slash" : "bi bi-eye";
      }
    });
  });

  // Command Palette (Ctrl+K / Cmd+K)
  const cmdBackdrop = document.getElementById("admCmdBackdrop");
  const cmdOpenBtn = document.getElementById("admCmdOpenBtn");
  const cmdInput = document.getElementById("admCmdInput");
  const cmdList = document.getElementById("admCmdList");
  const cmdThemeBtn = document.getElementById("admCmdThemeBtn");

  function openCmdPalette() {
    if (!cmdBackdrop) return;
    cmdBackdrop.classList.add("is-open");
    if (cmdInput) {
      cmdInput.value = "";
      filterCmdItems("");
      setTimeout(() => cmdInput.focus(), 20);
    }
  }

  function closeCmdPalette() {
    if (!cmdBackdrop) return;
    cmdBackdrop.classList.remove("is-open");
  }

  function filterCmdItems(query) {
    if (!cmdList) return;
    const q = query.trim().toLowerCase();
    const items = Array.from(cmdList.querySelectorAll(".adm-cmd-item"));
    let firstVisible = null;
    items.forEach((item) => {
      const text = `${item.textContent || ""} ${item.getAttribute("data-cmd-label") || ""}`.toLowerCase();
      const match = !q || text.includes(q);
      item.style.display = match ? "flex" : "none";
      item.classList.remove("is-selected");
      if (match && !firstVisible) {
        firstVisible = item;
      }
    });
    if (firstVisible) {
      firstVisible.classList.add("is-selected");
    }
  }

  if (cmdOpenBtn) {
    cmdOpenBtn.addEventListener("click", openCmdPalette);
  }
  if (cmdBackdrop) {
    cmdBackdrop.addEventListener("click", (e) => {
      if (e.target === cmdBackdrop) closeCmdPalette();
    });
  }
  if (cmdInput) {
    cmdInput.addEventListener("input", () => filterCmdItems(cmdInput.value));
    cmdInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeCmdPalette();
      } else if (e.key === "Enter") {
        const selected = cmdList?.querySelector(".adm-cmd-item.is-selected");
        if (selected) {
          e.preventDefault();
          selected.click();
        }
      }
    });
  }
  if (cmdThemeBtn) {
    cmdThemeBtn.addEventListener("click", () => {
      toggleTheme();
      closeCmdPalette();
    });
  }

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (cmdBackdrop?.classList.contains("is-open")) {
        closeCmdPalette();
      } else {
        openCmdPalette();
      }
    } else if (e.key === "Escape") {
      closeCmdPalette();
      setSidebarOpen(false);
    }
  });

  // Confirmation modal for destructive / role-changing forms
  const confirmModalEl = document.getElementById("admConfirmModal");
  const confirmTitleEl = document.getElementById("admConfirmTitle");
  const confirmMessageEl = document.getElementById("admConfirmMessage");
  const confirmSubmitBtn = document.getElementById("admConfirmSubmitBtn");
  let pendingForm = null;

  if (confirmModalEl && confirmSubmitBtn && typeof window.bootstrap !== "undefined") {
    const modal = new window.bootstrap.Modal(confirmModalEl);

    document.querySelectorAll("form[data-adm-confirm]").forEach((form) => {
      form.addEventListener("submit", (e) => {
        if (form.dataset.admConfirmed === "1") return;
        e.preventDefault();
        pendingForm = form;

        if (confirmTitleEl) {
          confirmTitleEl.textContent = form.getAttribute("data-confirm-title") || "Confirm Action";
        }
        if (confirmMessageEl) {
          confirmMessageEl.textContent =
            form.getAttribute("data-confirm-message") || "Are you sure you want to continue?";
        }

        const isDanger = form.getAttribute("data-confirm-danger") === "true";
        confirmSubmitBtn.className = isDanger ? "adm-btn adm-btn-danger" : "adm-btn adm-btn-primary";
        confirmSubmitBtn.textContent = isDanger ? "Delete" : "Confirm";
        modal.show();
      });
    });

    confirmSubmitBtn.addEventListener("click", () => {
      if (!pendingForm) return;
      pendingForm.dataset.admConfirmed = "1";
      const formToSubmit = pendingForm;
      pendingForm = null;
      modal.hide();
      formToSubmit.submit();
    });
  }
})();
