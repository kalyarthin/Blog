import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = "3097";
const ADMIN_PORT = "4097";
const ADMIN_HOST = "127.0.0.1";
const ADMIN_BASE_PATH = "/ops-test";
const BASE = `http://localhost:${PORT}`;
const ADMIN_BASE = `http://${ADMIN_HOST}:${ADMIN_PORT}${ADMIN_BASE_PATH}`;
const ADMIN_ORIGIN = `http://${ADMIN_HOST}:${ADMIN_PORT}`;

let server;

function extractCsrfToken(html) {
  const match = html.match(/<meta name="csrf-token" content="([^"]+)"/i);
  return match ? match[1] : "";
}

function mergeCookies(existing, setCookieHeaders) {
  const jar = new Map();
  if (existing) {
    for (const part of existing.split(";")) {
      const [k, ...rest] = part.trim().split("=");
      if (k) jar.set(k, rest.join("="));
    }
  }
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  for (const header of list) {
    const pair = header.split(";")[0];
    const [k, ...rest] = pair.trim().split("=");
    if (k) jar.set(k, rest.join("="));
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function loginPublicAs(email, password) {
  const loginPageRes = await fetch(`${BASE}/auth/login`);
  const loginPageHtml = await loginPageRes.text();
  let cookie = mergeCookies(
    "",
    loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"),
  );
  let csrf = extractCsrfToken(loginPageHtml);

  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
    },
    body: new URLSearchParams({ _csrf: csrf, email, password }),
    redirect: "manual",
  });
  assert.equal(loginRes.status, 302, `Expected public login redirect for ${email}`);
  cookie = mergeCookies(
    cookie,
    loginRes.headers.getSetCookie?.() || loginRes.headers.get("set-cookie"),
  );

  const homeRes = await fetch(`${BASE}/`, { headers: { Cookie: cookie } });
  const homeHtml = await homeRes.text();
  csrf = extractCsrfToken(homeHtml);
  return { cookie, csrf, homeHtml };
}

async function loginAdminConsole(email, password) {
  const loginPageRes = await fetch(`${ADMIN_BASE}/login`);
  assert.equal(loginPageRes.status, 200);
  const loginPageHtml = await loginPageRes.text();
  let cookie = mergeCookies(
    "",
    loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"),
  );
  let csrf = extractCsrfToken(loginPageHtml);

  const loginRes = await fetch(`${ADMIN_BASE}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
    },
    body: new URLSearchParams({ _csrf: csrf, email, password }),
    redirect: "manual",
  });
  assert.equal(loginRes.status, 302, `Expected private admin login redirect for ${email}`);
  cookie = mergeCookies(
    cookie,
    loginRes.headers.getSetCookie?.() || loginRes.headers.get("set-cookie"),
  );

  const dashRes = await fetch(ADMIN_BASE, { headers: { Cookie: cookie } });
  assert.equal(dashRes.status, 200);
  const dashHtml = await dashRes.text();
  csrf = extractCsrfToken(dashHtml);
  return { cookie, csrf, dashHtml };
}

before(async () => {
  const isWin = process.platform === "win32";
  server = spawn("npx", ["--no-install", "tsx", "app.js"], {
    env: { ...process.env, PORT, ADMIN_PORT, ADMIN_HOST, ADMIN_BASE_PATH },
    shell: isWin,
    detached: !isWin,
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise((resolve, reject) => {
    let publicReady = false;
    let adminReady = false;
    const timeout = setTimeout(() => reject(new Error("Server startup timed out")), 30000);
    server.stdout.on("data", (d) => {
      const text = d.toString();
      if (text.includes("Server is running")) publicReady = true;
      if (text.includes("Private Admin Dashboard is running")) adminReady = true;
      if (publicReady && adminReady) {
        clearTimeout(timeout);
        resolve();
      }
    });
    server.stderr.on("data", (d) => {
      process.stderr.write(d.toString());
    });
  });
});

after(() => {
  if (!server?.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true });
  } else {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {
      server.kill("SIGKILL");
    }
  }
});

test("Public site is completely decoupled from private admin routes", async () => {
  const publicAdminRes = await fetch(`${BASE}/admin`);
  assert.equal(publicAdminRes.status, 404);

  const publicOpsRes = await fetch(`${BASE}${ADMIN_BASE_PATH}`);
  assert.equal(publicOpsRes.status, 404);

  const adminPublicSession = await loginPublicAs("admin@gmail.com", "123456");
  assert.ok(!adminPublicSession.homeHtml.includes('href="/admin"'), "Public navbar must not link to /admin");
  assert.ok(!adminPublicSession.homeHtml.includes(ADMIN_BASE_PATH), "Public navbar must not expose private admin route");
});

test("Private port root returns 404 and unauthenticated requests to private route are blocked", async () => {
  const rootRes = await fetch(`${ADMIN_ORIGIN}/`);
  assert.equal(rootRes.status, 404);

  const htmlRes = await fetch(ADMIN_BASE, { redirect: "manual" });
  assert.equal(htmlRes.status, 302);
  assert.equal(htmlRes.headers.get("location"), `${ADMIN_BASE_PATH}/login`);
  assert.match(htmlRes.headers.get("x-robots-tag") || "", /noindex/i);

  const jsonRes = await fetch(ADMIN_BASE, {
    headers: { Accept: "application/json" },
  });
  assert.equal(jsonRes.status, 401);
});

test("Non-admin USER is rejected at private admin login with 403", async () => {
  const loginPageRes = await fetch(`${ADMIN_BASE}/login`);
  const loginHtml = await loginPageRes.text();
  const cookie = mergeCookies(
    "",
    loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"),
  );
  const csrf = extractCsrfToken(loginHtml);

  const attemptRes = await fetch(`${ADMIN_BASE}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
    },
    body: new URLSearchParams({ _csrf: csrf, email: "sulin@gmail.com", password: "123456" }),
    redirect: "manual",
  });
  assert.equal(attemptRes.status, 403);
  const attemptHtml = await attemptRes.text();
  assert.ok(attemptHtml.includes("administrator privileges required"));
});

test("Admin can access all private dashboard tabs and ADMIN accounts are excluded from dashboard lists", async () => {
  const admin = await loginAdminConsole("admin@gmail.com", "123456");

  for (const suffix of ["", "/users", "/posts", "/categories", "/comments", "/reports", "/logs"]) {
    const res = await fetch(`${ADMIN_BASE}${suffix}`, { headers: { Cookie: admin.cookie } });
    assert.equal(res.status, 200, `Expected 200 OK on ${ADMIN_BASE}${suffix}`);
    const html = await res.text();
    if (suffix === "") {
      assert.ok(html.includes("Category Distribution"), "Overview should render Category Distribution");
      assert.ok(!html.includes("(%)"), "Category Distribution percentages must not be blank");
      assert.match(html, /\(\d+%\)/, "Category Distribution should display numeric percentages");
    }
    assert.ok(html.includes("Admin Dashboard"), `${ADMIN_BASE}${suffix} renders Admin Dashboard header`);
    assert.ok(html.includes('content="noindex, nofollow, noarchive"'), "Private noindex meta tag present");
  }

  const overviewRes = await fetch(ADMIN_BASE, { headers: { Cookie: admin.cookie } });
  const overviewHtml = await overviewRes.text();
  assert.ok(overviewHtml.includes("admin(s)"), "Overview KPI footer shows admin count");

  const adminUsersRes = await fetch(`${ADMIN_BASE}/users?q=admin%40gmail.com`, {
    headers: { Cookie: admin.cookie },
  });
  const adminUsersHtml = await adminUsersRes.text();
  assert.ok(adminUsersHtml.includes("No members match the selected filters."), "Users list excludes ADMIN accounts");
  assert.ok(!adminUsersHtml.includes("<table class=\"adm-table\">"), "Users table is not rendered for ADMIN query");

  const regularUsersRes = await fetch(`${ADMIN_BASE}/users?q=sulin%40gmail.com`, {
    headers: { Cookie: admin.cookie },
  });
  const regularUsersHtml = await regularUsersRes.text();
  assert.ok(regularUsersHtml.includes("sulin@gmail.com"), "Users list still includes regular USER accounts");
});

test("Admin end-to-end moderation: report triage, post visibility, comment delete, role toggle, user delete", async () => {
  const uniqueSuffix = Date.now();
  const testEmail = `admintest${uniqueSuffix}@gmail.com`;
  const testName = `Admin Test ${uniqueSuffix}`;

  const admin = await loginAdminConsole("admin@gmail.com", "123456");
  const extractTotalMembers = (html) => {
    const m = html.match(/Total Members<\/span>[\s\S]*?<div class="adm-kpi-value">(\d+)<\/div>/);
    return m ? Number(m[1]) : null;
  };
  const beforeRegOverview = await (await fetch(ADMIN_BASE, { headers: { Cookie: admin.cookie } })).text();
  const initialTotalMembers = extractTotalMembers(beforeRegOverview);
  assert.ok(Number.isInteger(initialTotalMembers), "Overview renders Total Members count");

  // 1. Register a disposable user on public site (not yet logged in)
  const regPage = await fetch(`${BASE}/auth/register`);
  const regHtml = await regPage.text();
  const regCookie = mergeCookies(
    "",
    regPage.headers.getSetCookie?.() || regPage.headers.get("set-cookie"),
  );
  const regCsrf = extractCsrfToken(regHtml);

  const regRes = await fetch(`${BASE}/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: regCookie,
    },
    body: new URLSearchParams({
      _csrf: regCsrf,
      username: testName,
      email: testEmail,
      password: "password123",
      acceptTerms: "on",
    }),
    redirect: "manual",
  });
  assert.equal(regRes.status, 302);

  // Registered-only user (never logged in) must NOT appear in admin dashboard or count
  const unloggedUsersHtml = await (
    await fetch(`${ADMIN_BASE}/users?q=${encodeURIComponent(testEmail)}`, {
      headers: { Cookie: admin.cookie },
    })
  ).text();
  assert.ok(
    unloggedUsersHtml.includes("No members match the selected filters."),
    "Unlogged registered user is excluded from admin users list",
  );
  const afterRegOverview = await (await fetch(ADMIN_BASE, { headers: { Cookie: admin.cookie } })).text();
  assert.equal(
    extractTotalMembers(afterRegOverview),
    initialTotalMembers,
    "Total Members count excludes registered user who has not logged in",
  );

  // 2. Disposable user logs in and creates a post on public site
  const testUser = await loginPublicAs(testEmail, "password123");
  const afterLoginOverview = await (await fetch(ADMIN_BASE, { headers: { Cookie: admin.cookie } })).text();
  assert.equal(
    extractTotalMembers(afterLoginOverview),
    initialTotalMembers + 1,
    "Total Members count increments by 1 once the user logs in",
  );
  const postTitle = `Moderation Test Post ${uniqueSuffix}`;
  const createPostRes = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: testUser.cookie,
    },
    body: new URLSearchParams({
      _csrf: testUser.csrf,
      title: postTitle,
      category: "Minimalist",
      content: "Testing admin moderation workflow end to end.",
      visibility: "PUBLIC",
    }),
    redirect: "manual",
  });
  assert.equal(createPostRes.status, 302);

  // Find the newly created post ID on private admin console
  const adminPostsRes = await fetch(`${ADMIN_BASE}/posts?q=${encodeURIComponent(postTitle)}`, {
    headers: { Cookie: admin.cookie },
  });
  const adminPostsHtml = await adminPostsRes.text();
  const postMatch = adminPostsHtml.match(new RegExp(`action="${ADMIN_BASE_PATH}/posts/(\\d+)/visibility"`));
  assert.ok(postMatch, "Newly created post appears in private admin posts");
  const postId = postMatch[1];

  // 3. Another user (sulin) reports the post & adds a comment on public site
  const sulin = await loginPublicAs("sulin@gmail.com", "123456");
  const reportRes = await fetch(`${BASE}/posts/${postId}/report`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Cookie: sulin.cookie,
      "X-CSRF-Token": sulin.csrf,
    },
  });
  assert.equal(reportRes.status, 200);

  const commentText = `Temp moderation comment ${uniqueSuffix}`;
  const commentRes = await fetch(`${BASE}/posts/${postId}/comments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: sulin.cookie,
    },
    body: new URLSearchParams({ _csrf: sulin.csrf, content: commentText }),
    redirect: "manual",
  });
  assert.equal(commentRes.status, 302);

  // 4. Admin sees report in private queue and dismisses it
  const reportsRes = await fetch(`${ADMIN_BASE}/reports?q=${encodeURIComponent(postTitle)}`, {
    headers: { Cookie: admin.cookie },
  });
  const reportsHtml = await reportsRes.text();
  assert.ok(reportsHtml.includes(postTitle), "Reported post appears in private reports queue");

  const dismissRes = await fetch(`${ADMIN_BASE}/reports/posts/${postId}/dismiss`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: `${ADMIN_BASE_PATH}/reports` }),
    redirect: "manual",
  });
  assert.equal(dismissRes.status, 302);

  // 5. Admin toggles post visibility to ONLY_ME
  const hideRes = await fetch(`${ADMIN_BASE}/posts/${postId}/visibility`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, visibility: "ONLY_ME", returnTo: `${ADMIN_BASE_PATH}/posts` }),
    redirect: "manual",
  });
  assert.equal(hideRes.status, 302);

  // 6. Admin finds and deletes the test comment
  const commentsRes = await fetch(`${ADMIN_BASE}/comments?q=${encodeURIComponent(commentText)}`, {
    headers: { Cookie: admin.cookie },
  });
  const commentsHtml = await commentsRes.text();
  const commentMatch = commentsHtml.match(new RegExp(`action="${ADMIN_BASE_PATH}/comments/(\\d+)/delete"`));
  assert.ok(commentMatch, "Comment appears in private admin comments");
  const delCommentRes = await fetch(`${ADMIN_BASE}/comments/${commentMatch[1]}/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: `${ADMIN_BASE_PATH}/comments` }),
    redirect: "manual",
  });
  assert.equal(delCommentRes.status, 302);

  // 7. Admin promotes then demotes the disposable user, then deletes them
  const usersRes = await fetch(`${ADMIN_BASE}/users?q=${encodeURIComponent(testEmail)}`, {
    headers: { Cookie: admin.cookie },
  });
  const usersHtml = await usersRes.text();
  const userMatch = usersHtml.match(new RegExp(`action="${ADMIN_BASE_PATH}/users/(\\d+)/delete"`));
  assert.ok(userMatch, "Disposable user appears in private admin users");
  const targetUserId = userMatch[1];

  const promoteRes = await fetch(`${ADMIN_BASE}/users/${targetUserId}/role`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, role: "ADMIN", returnTo: `${ADMIN_BASE_PATH}/users` }),
    redirect: "manual",
  });
  assert.equal(promoteRes.status, 302);

  const demoteRes = await fetch(`${ADMIN_BASE}/users/${targetUserId}/role`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, role: "USER", returnTo: `${ADMIN_BASE_PATH}/users` }),
    redirect: "manual",
  });
  assert.equal(demoteRes.status, 302);

  const delUserRes = await fetch(`${ADMIN_BASE}/users/${targetUserId}/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: `${ADMIN_BASE_PATH}/users` }),
    redirect: "manual",
  });
  assert.equal(delUserRes.status, 302);
});

test("QA Security: CSP, noindex, HttpOnly cookie, CSRF enforcement, and session isolation", async () => {
  const loginPageRes = await fetch(`${ADMIN_BASE}/login`);
  const csp = loginPageRes.headers.get("content-security-policy") || "";
  assert.ok(csp.includes("default-src 'self'"), "Private admin CSP must be set");
  assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"), "Private admin script-src must not allow unsafe-inline");
  assert.match(loginPageRes.headers.get("x-robots-tag") || "", /noindex/i);
  assert.match(loginPageRes.headers.get("cache-control") || "", /no-store/i);

  const setCookies = loginPageRes.headers.getSetCookie?.() || [loginPageRes.headers.get("set-cookie") || ""];
  const adminSidCookie = setCookies.find((c) => c.startsWith("admin_console.sid="));
  assert.ok(adminSidCookie, "Private admin sets isolated admin_console.sid cookie");
  assert.match(adminSidCookie, /HttpOnly/i);
  assert.match(adminSidCookie, /SameSite=Lax/i);

  // CSRF blocks POST without token on private admin port
  const csrfLoginRes = await fetch(`${ADMIN_BASE}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ email: "admin@gmail.com", password: "123456" }),
  });
  assert.equal(csrfLoginRes.status, 403);

  // Public site admin session (connect.sid) does NOT authenticate on private admin port
  const publicAdmin = await loginPublicAs("admin@gmail.com", "123456");
  const crossPortRes = await fetch(ADMIN_BASE, {
    headers: { Cookie: publicAdmin.cookie },
    redirect: "manual",
  });
  assert.equal(crossPortRes.status, 302);
  assert.equal(crossPortRes.headers.get("location"), `${ADMIN_BASE_PATH}/login`);
});

test("QA Auth & Logout: invalid credentials return 400/401 and logout invalidates session", async () => {
  const loginPageRes = await fetch(`${ADMIN_BASE}/login`);
  const loginHtml = await loginPageRes.text();
  const cookie = mergeCookies(
    "",
    loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"),
  );
  const csrf = extractCsrfToken(loginHtml);

  const emptyRes = await fetch(`${ADMIN_BASE}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf, email: "", password: "" }),
  });
  assert.equal(emptyRes.status, 400);

  const badPassRes = await fetch(`${ADMIN_BASE}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf, email: "admin@gmail.com", password: "wrongpassword" }),
  });
  assert.equal(badPassRes.status, 401);

  const admin = await loginAdminConsole("admin@gmail.com", "123456");
  const logoutRes = await fetch(`${ADMIN_BASE}/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf }),
    redirect: "manual",
  });
  assert.equal(logoutRes.status, 302);
  assert.equal(logoutRes.headers.get("location"), `${ADMIN_BASE_PATH}/login`);

  const afterLogoutRes = await fetch(ADMIN_BASE, {
    headers: { Cookie: admin.cookie },
    redirect: "manual",
  });
  assert.equal(afterLogoutRes.status, 302);
  assert.equal(afterLogoutRes.headers.get("location"), `${ADMIN_BASE_PATH}/login`);
});

test("QA Boundaries & Resilience: invalid IDs, 404s, open-redirect prevention, pagination & Unicode search", async () => {
  const admin = await loginAdminConsole("admin@gmail.com", "123456");

  // Invalid IDs / enums -> PRG 302 redirect with error flash
  const invalidRoleRes = await fetch(`${ADMIN_BASE}/users/abc/role`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, role: "SUPERADMIN" }),
    redirect: "manual",
  });
  assert.equal(invalidRoleRes.status, 302);
  assert.equal(invalidRoleRes.headers.get("location"), `${ADMIN_BASE_PATH}/users`);
  const afterInvalidRoleHtml = await (await fetch(`${ADMIN_BASE}/users`, { headers: { Cookie: admin.cookie } })).text();
  assert.ok(afterInvalidRoleHtml.includes("Invalid user or role selection."));

  const invalidVisRes = await fetch(`${ADMIN_BASE}/posts/0/visibility`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, visibility: "DRAFT" }),
    redirect: "manual",
  });
  assert.equal(invalidVisRes.status, 302);
  assert.equal(invalidVisRes.headers.get("location"), `${ADMIN_BASE_PATH}/posts`);

  // Non-existent IDs -> PRG 302 redirect with Not Found flash
  const missingPostRes = await fetch(`${ADMIN_BASE}/posts/99999999/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf }),
    redirect: "manual",
  });
  assert.equal(missingPostRes.status, 302);
  const afterMissingPostHtml = await (await fetch(`${ADMIN_BASE}/posts`, { headers: { Cookie: admin.cookie } })).text();
  assert.ok(afterMissingPostHtml.includes("Post not found."));

  const missingCommentRes = await fetch(`${ADMIN_BASE}/comments/99999999/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf }),
    redirect: "manual",
  });
  assert.equal(missingCommentRes.status, 302);
  const afterMissingCommentHtml = await (await fetch(`${ADMIN_BASE}/comments`, { headers: { Cookie: admin.cookie } })).text();
  assert.ok(afterMissingCommentHtml.includes("Comment not found."));

  // Open-redirect prevention on returnTo
  const evilRedirectRes = await fetch(`${ADMIN_BASE}/posts/99999999/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: "https://evil.example.com" }),
    redirect: "manual",
  });
  assert.equal(evilRedirectRes.headers.get("location"), `${ADMIN_BASE_PATH}/posts`);

  const protoRelRedirectRes = await fetch(`${ADMIN_BASE}/posts/99999999/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: "//evil.example.com" }),
    redirect: "manual",
  });
  assert.equal(protoRelRedirectRes.headers.get("location"), `${ADMIN_BASE_PATH}/posts`);

  // Pagination & Unicode/special-char search boundaries -> 200 OK
  for (const query of ["?page=0", "?page=-5", "?page=999999", "?page=abc", `?q=${encodeURIComponent("%_'\"✨no-match")}`]) {
    for (const tab of ["/users", "/posts", "/categories", "/comments", "/reports"]) {
      const res = await fetch(`${ADMIN_BASE}${tab}${query}`, { headers: { Cookie: admin.cookie } });
      assert.equal(res.status, 200, `Expected 200 OK for ${tab}${query}`);
    }
  }
});

test("QA Pagination Filter & Title Sort work across all admin tables", async () => {
  const admin = await loginAdminConsole("admin@gmail.com", "123456");

  for (const tab of ["/users", "/posts", "/categories", "/comments", "/reports"]) {
    for (const sort of ["title_asc", "title_desc"]) {
      const res = await fetch(`${ADMIN_BASE}${tab}?limit=5&sort=${sort}`, {
        headers: { Cookie: admin.cookie },
      });
      assert.equal(res.status, 200, `Expected 200 OK for ${tab}?limit=5&sort=${sort}`);
      const html = await res.text();
      assert.ok(html.includes(`value="5" selected`), `${tab} preserves limit=5 selection`);
      assert.ok(html.includes(`value="${sort}" selected`), `${tab} preserves sort=${sort} selection`);
    }
  }
});

test("Admin Category CRUD: create, duplicate guard, rename with post cascade, in-use delete guard, and delete", async () => {
  const admin = await loginAdminConsole("admin@gmail.com", "123456");
  const writer = await loginPublicAs("sulin@gmail.com", "123456");

  // 1. Initial GET /categories lists seeded default categories
  const listRes = await fetch(`${ADMIN_BASE}/categories`, { headers: { Cookie: admin.cookie } });
  assert.equal(listRes.status, 200);
  const listHtml = await listRes.text();
  assert.ok(listHtml.includes("Luxury"), "Expected seeded category Luxury");

  // 2. Reject invalid (too short) category name
  const invalidRes = await fetch(`${ADMIN_BASE}/categories`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, name: "A" }),
    redirect: "manual",
  });
  assert.equal(invalidRes.status, 302);
  const invalidHtml = await (
    await fetch(`${ADMIN_BASE}/categories`, { headers: { Cookie: admin.cookie } })
  ).text();
  assert.ok(invalidHtml.includes("between 2 and 40 characters"));

  // 3. Create a new category
  const initialName = `Avant Garde ${Date.now()}`;
  const createRes = await fetch(`${ADMIN_BASE}/categories`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, name: initialName }),
    redirect: "manual",
  });
  assert.equal(createRes.status, 302);

  const afterCreateHtml = await (
    await fetch(`${ADMIN_BASE}/categories?q=${encodeURIComponent(initialName)}`, {
      headers: { Cookie: admin.cookie },
    })
  ).text();
  assert.ok(afterCreateHtml.includes(initialName), "Newly created category should appear in list");

  // Extract category ID from its rename form action
  const idMatch = afterCreateHtml.match(/\/categories\/(\d+)\/update/);
  assert.ok(idMatch, "Expected category update form action");
  const categoryId = idMatch[1];

  // 4. Reject case-insensitive duplicate
  const dupRes = await fetch(`${ADMIN_BASE}/categories`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, name: initialName.toLowerCase() }),
    redirect: "manual",
  });
  assert.equal(dupRes.status, 302);
  const dupHtml = await (
    await fetch(`${ADMIN_BASE}/categories`, { headers: { Cookie: admin.cookie } })
  ).text();
  assert.ok(dupHtml.includes("already exists"));

  // 5. Public writer can publish a post using the newly created category
  const postTitle = `Category Cascade Story ${Date.now()}`;
  const createPostRes = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: writer.cookie },
    body: new URLSearchParams({
      _csrf: writer.csrf,
      title: postTitle,
      category: initialName,
      content: "Testing dynamic category creation and cascade rename.",
      visibility: "PUBLIC",
    }),
    redirect: "manual",
  });
  assert.equal(createPostRes.status, 302);

  // 6. Guardrail: deleting a category that still has stories is blocked
  const blockedDeleteRes = await fetch(`${ADMIN_BASE}/categories/${categoryId}/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf }),
    redirect: "manual",
  });
  assert.equal(blockedDeleteRes.status, 302);
  const blockedHtml = await (
    await fetch(`${ADMIN_BASE}/categories`, { headers: { Cookie: admin.cookie } })
  ).text();
  assert.ok(blockedHtml.includes("still use it"));

  // 7. Rename category and verify post category cascades
  const renamedName = `Resort Edit ${Date.now()}`;
  const renameRes = await fetch(`${ADMIN_BASE}/categories/${categoryId}/update`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf, name: renamedName }),
    redirect: "manual",
  });
  assert.equal(renameRes.status, 302);

  const publicFilteredHtml = await (
    await fetch(`${BASE}/posts?category=${encodeURIComponent(renamedName)}`)
  ).text();
  assert.ok(publicFilteredHtml.includes(postTitle), "Renamed category should cascade to existing posts");

  // 8. Clean up: delete the post via admin, then delete the now-unused category
  const adminPostsHtml = await (
    await fetch(`${ADMIN_BASE}/posts?q=${encodeURIComponent(postTitle)}`, {
      headers: { Cookie: admin.cookie },
    })
  ).text();
  const postIdMatch = adminPostsHtml.match(/\/posts\/(\d+)\/delete/);
  assert.ok(postIdMatch, "Expected created post in admin posts list");
  await fetch(`${ADMIN_BASE}/posts/${postIdMatch[1]}/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf }),
    redirect: "manual",
  });

  const deleteRes = await fetch(`${ADMIN_BASE}/categories/${categoryId}/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
    body: new URLSearchParams({ _csrf: admin.csrf }),
    redirect: "manual",
  });
  assert.equal(deleteRes.status, 302);

  const afterDeleteHtml = await (
    await fetch(`${ADMIN_BASE}/categories?q=${encodeURIComponent(renamedName)}`, {
      headers: { Cookie: admin.cookie },
    })
  ).text();
  assert.ok(afterDeleteHtml.includes("Deleted category"), "Expected deletion confirmation flash");
  assert.ok(afterDeleteHtml.includes("No categories match your search."), "Deleted category should no longer appear in table");
});

test("Admin Activity Logs & Per-User History: records user and admin events and filters accurately", async () => {
  const writer = await loginPublicAs("sulin@gmail.com", "123456");
  const admin = await loginAdminConsole("admin@gmail.com", "123456");

  // 1. Writer creates a post -> should record USER_LOGIN and POST_CREATE
  const uniqueTitle = `Audit Trail Story ${Date.now()}`;
  const createRes = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: writer.cookie },
    body: new URLSearchParams({
      _csrf: writer.csrf,
      title: uniqueTitle,
      category: "Luxury",
      content: "Testing activity log recording.",
      visibility: "PUBLIC",
    }),
    redirect: "manual",
  });
  assert.equal(createRes.status, 302);

  // 2. Admin /logs displays ADMIN_LOGIN and POST_CREATE
  const logsRes = await fetch(`${ADMIN_BASE}/logs?q=${encodeURIComponent(uniqueTitle)}`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(logsRes.status, 200);
  const logsHtml = await logsRes.text();
  assert.ok(logsHtml.includes("POST_CREATE"), "Expected POST_CREATE action badge in /logs");
  assert.ok(logsHtml.includes(uniqueTitle), "Expected created post summary in /logs");

  // 3. Action filter works
  const authLogsRes = await fetch(`${ADMIN_BASE}/logs?action=USER_LOGIN`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(authLogsRes.status, 200);
  const authLogsHtml = await authLogsRes.text();
  assert.ok(authLogsHtml.includes("USER_LOGIN"), "Expected USER_LOGIN in filtered logs");

  // 4. Per-user history page (/users/:id/history) works
  const usersHtml = await (
    await fetch(`${ADMIN_BASE}/users?q=${encodeURIComponent("sulin@gmail.com")}`, {
      headers: { Cookie: admin.cookie },
    })
  ).text();
  const historyMatch = usersHtml.match(/\/users\/(\d+)\/history/);
  assert.ok(historyMatch, "Expected History link on member row");
  const sulinId = historyMatch[1];

  const historyRes = await fetch(`${ADMIN_BASE}/users/${sulinId}/history`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(historyRes.status, 200);
  const historyHtml = await historyRes.text();
  assert.ok(historyHtml.includes("sulin@gmail.com"), "Expected member email on user history page");
  assert.ok(historyHtml.includes(uniqueTitle), "Expected user's post creation in their history");

  // 5. Invalid user history ID redirects cleanly to /users
  const badHistoryRes = await fetch(`${ADMIN_BASE}/users/99999999/history`, {
    headers: { Cookie: admin.cookie },
    redirect: "manual",
  });
  assert.equal(badHistoryRes.status, 302);
  assert.equal(badHistoryRes.headers.get("location"), `${ADMIN_BASE_PATH}/users`);

  // Clean up test post
  const adminPostsHtml = await (
    await fetch(`${ADMIN_BASE}/posts?q=${encodeURIComponent(uniqueTitle)}`, {
      headers: { Cookie: admin.cookie },
    })
  ).text();
  const postIdMatch = adminPostsHtml.match(/\/posts\/(\d+)\/delete/);
  if (postIdMatch) {
    await fetch(`${ADMIN_BASE}/posts/${postIdMatch[1]}/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: admin.cookie },
      body: new URLSearchParams({ _csrf: admin.csrf }),
      redirect: "manual",
    });
  }
});
