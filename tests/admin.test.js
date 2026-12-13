import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = "3097";
const BASE = `http://localhost:${PORT}`;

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

async function loginAs(email, password) {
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
  assert.equal(loginRes.status, 302, `Expected login redirect for ${email}`);
  cookie = mergeCookies(
    cookie,
    loginRes.headers.getSetCookie?.() || loginRes.headers.get("set-cookie"),
  );

  const homeRes = await fetch(`${BASE}/`, { headers: { Cookie: cookie } });
  const homeHtml = await homeRes.text();
  csrf = extractCsrfToken(homeHtml);
  return { cookie, csrf, homeHtml };
}

before(async () => {
  const isWin = process.platform === "win32";
  server = spawn("npx", ["--no-install", "tsx", "app.js"], {
    env: { ...process.env, PORT },
    shell: isWin,
    detached: !isWin,
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Server startup timed out")), 30000);
    server.stdout.on("data", (d) => {
      if (d.toString().includes("Server is running")) {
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

test("Unauthenticated requests to /admin are blocked", async () => {
  const htmlRes = await fetch(`${BASE}/admin`, { redirect: "manual" });
  assert.equal(htmlRes.status, 302);
  assert.equal(htmlRes.headers.get("location"), "/auth/login");

  const jsonRes = await fetch(`${BASE}/admin`, {
    headers: { Accept: "application/json" },
  });
  assert.equal(jsonRes.status, 401);
});

test("Non-admin USER receives 403 on /admin routes and mutations", async () => {
  const userSession = await loginAs("sulin@gmail.com", "123456");
  assert.ok(!userSession.homeHtml.includes('href="/admin"'), "Regular user navbar hides /admin link");

  const adminPageRes = await fetch(`${BASE}/admin`, {
    headers: { Cookie: userSession.cookie },
  });
  assert.equal(adminPageRes.status, 403);
  const adminPageHtml = await adminPageRes.text();
  assert.ok(adminPageHtml.includes("Admin Access Required"));

  const usersJsonRes = await fetch(`${BASE}/admin/users`, {
    headers: { Cookie: userSession.cookie, Accept: "application/json" },
  });
  assert.equal(usersJsonRes.status, 403);

  const mutationRes = await fetch(`${BASE}/admin/posts/1/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Cookie: userSession.cookie,
    },
    body: new URLSearchParams({ _csrf: userSession.csrf }),
  });
  assert.equal(mutationRes.status, 403);
});

test("Admin can access all dashboard tabs and guardrails block self-demotion/self-deletion", async () => {
  const admin = await loginAs("admin@gmail.com", "123456");
  assert.ok(admin.homeHtml.includes('href="/admin"'), "Admin navbar shows /admin link");

  for (const route of ["/admin", "/admin/users", "/admin/posts", "/admin/comments", "/admin/reports"]) {
    const res = await fetch(`${BASE}${route}`, { headers: { Cookie: admin.cookie } });
    assert.equal(res.status, 200, `Expected 200 OK on ${route}`);
    const html = await res.text();
    assert.ok(html.includes("Admin Dashboard"), `${route} renders Admin Dashboard header`);
  }

  // Extract admin's own userId from navbar profile link
  const usersRes = await fetch(`${BASE}/admin/users?q=admin%40gmail.com`, {
    headers: { Cookie: admin.cookie },
  });
  const usersHtml = await usersRes.text();
  const selfMatch = usersHtml.match(/action="\/admin\/users\/(\d+)\/role"/);
  assert.ok(selfMatch, "Admin user row rendered");
  const adminId = selfMatch[1];

  // Self-demotion guardrail (PRG redirect with error flash)
  const demoteSelfRes = await fetch(`${BASE}/admin/users/${adminId}/role`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, role: "USER", returnTo: "/admin/users" }),
    redirect: "manual",
  });
  assert.equal(demoteSelfRes.status, 302);
  const afterDemoteHtml = await (await fetch(`${BASE}/admin/users`, { headers: { Cookie: admin.cookie } })).text();
  assert.ok(afterDemoteHtml.includes("You cannot demote your own admin account."));

  // Self-deletion guardrail (PRG redirect with error flash)
  const deleteSelfRes = await fetch(`${BASE}/admin/users/${adminId}/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: "/admin/users" }),
    redirect: "manual",
  });
  assert.equal(deleteSelfRes.status, 302);
  const afterDeleteHtml = await (await fetch(`${BASE}/admin/users`, { headers: { Cookie: admin.cookie } })).text();
  assert.ok(afterDeleteHtml.includes("You cannot delete your own active admin account."));
});

test("Admin end-to-end moderation: report triage, post visibility, comment delete, role toggle, user delete", async () => {
  const uniqueSuffix = Date.now();
  const testEmail = `admintest${uniqueSuffix}@gmail.com`;
  const testName = `Admin Test ${uniqueSuffix}`;

  // 1. Register a disposable user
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

  // 2. Disposable user creates a post and a comment
  const testUser = await loginAs(testEmail, "password123");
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

  // Find the newly created post ID
  const admin = await loginAs("admin@gmail.com", "123456");
  const adminPostsRes = await fetch(`${BASE}/admin/posts?q=${encodeURIComponent(postTitle)}`, {
    headers: { Cookie: admin.cookie },
  });
  const adminPostsHtml = await adminPostsRes.text();
  const postMatch = adminPostsHtml.match(/action="\/admin\/posts\/(\d+)\/visibility"/);
  assert.ok(postMatch, "Newly created post appears in /admin/posts");
  const postId = postMatch[1];

  // 3. Another user (sulin) reports the post & adds a comment
  const sulin = await loginAs("sulin@gmail.com", "123456");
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

  // 4. Admin sees report in /admin/reports and dismisses it
  const reportsRes = await fetch(`${BASE}/admin/reports?q=${encodeURIComponent(postTitle)}`, {
    headers: { Cookie: admin.cookie },
  });
  const reportsHtml = await reportsRes.text();
  assert.ok(reportsHtml.includes(postTitle), "Reported post appears in /admin/reports");

  const dismissRes = await fetch(`${BASE}/admin/reports/posts/${postId}/dismiss`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: "/admin/reports" }),
    redirect: "manual",
  });
  assert.equal(dismissRes.status, 302);

  // 5. Admin toggles post visibility to ONLY_ME
  const hideRes = await fetch(`${BASE}/admin/posts/${postId}/visibility`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, visibility: "ONLY_ME", returnTo: "/admin/posts" }),
    redirect: "manual",
  });
  assert.equal(hideRes.status, 302);

  // 6. Admin finds and deletes the test comment
  const commentsRes = await fetch(`${BASE}/admin/comments?q=${encodeURIComponent(commentText)}`, {
    headers: { Cookie: admin.cookie },
  });
  const commentsHtml = await commentsRes.text();
  const commentMatch = commentsHtml.match(/action="\/admin\/comments\/(\d+)\/delete"/);
  assert.ok(commentMatch, "Comment appears in /admin/comments");
  const delCommentRes = await fetch(`${BASE}/admin/comments/${commentMatch[1]}/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: "/admin/comments" }),
    redirect: "manual",
  });
  assert.equal(delCommentRes.status, 302);

  // 7. Admin promotes then demotes the disposable user, then deletes them (cleaning up user + post)
  const usersRes = await fetch(`${BASE}/admin/users?q=${encodeURIComponent(testEmail)}`, {
    headers: { Cookie: admin.cookie },
  });
  const usersHtml = await usersRes.text();
  const userMatch = usersHtml.match(/action="\/admin\/users\/(\d+)\/delete"/);
  assert.ok(userMatch, "Disposable user appears in /admin/users");
  const targetUserId = userMatch[1];

  const promoteRes = await fetch(`${BASE}/admin/users/${targetUserId}/role`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, role: "ADMIN", returnTo: "/admin/users" }),
    redirect: "manual",
  });
  assert.equal(promoteRes.status, 302);

  const demoteRes = await fetch(`${BASE}/admin/users/${targetUserId}/role`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, role: "USER", returnTo: "/admin/users" }),
    redirect: "manual",
  });
  assert.equal(demoteRes.status, 302);

  const delUserRes = await fetch(`${BASE}/admin/users/${targetUserId}/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: admin.cookie,
    },
    body: new URLSearchParams({ _csrf: admin.csrf, returnTo: "/admin/users" }),
    redirect: "manual",
  });
  assert.equal(delUserRes.status, 302);
});
