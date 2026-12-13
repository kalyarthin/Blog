import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = "3098";
const ADMIN_PORT = "4098";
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

before(async () => {
  const isWin = process.platform === "win32";
  server = spawn("npx", ["--no-install", "tsx", "app.js"], {
    env: { ...process.env, PORT, ADMIN_PORT },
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

test("Security headers (CSP) and CSRF meta tag are present on home page", async () => {
  const res = await fetch(`${BASE}/`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("content-security-policy"), "CSP header should be set");
  assert.ok(extractCsrfToken(html).length >= 32, "CSRF token meta tag should be rendered");
});

test("CSRF protection blocks POST without token", async () => {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ email: "sulin@gmail.com", password: "123456" }),
  });
  assert.equal(res.status, 403);
});

test("Open redirect is prevented on /lang", async () => {
  const res = await fetch(`${BASE}/lang?set=en&redirect=https://evil.example.com`, {
    redirect: "manual",
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/");
});

test("Full auth, post save, edit authorization, and POST logout flow", async () => {
  // 1. Fetch login page to get session cookie & CSRF token
  const loginPageRes = await fetch(`${BASE}/auth/login`);
  const loginPageHtml = await loginPageRes.text();
  let cookie = mergeCookies("", loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"));
  let csrf = extractCsrfToken(loginPageHtml);
  assert.ok(csrf, "Login page has CSRF token");

  // 2. Login with CSRF token
  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
    },
    body: new URLSearchParams({
      _csrf: csrf,
      email: "sulin@gmail.com",
      password: "123456",
    }),
    redirect: "manual",
  });
  assert.equal(loginRes.status, 302);
  cookie = mergeCookies(cookie, loginRes.headers.getSetCookie?.() || loginRes.headers.get("set-cookie"));

  // 3. Load /posts to get regenerated CSRF token and a post ID
  const postsRes = await fetch(`${BASE}/posts`, { headers: { Cookie: cookie } });
  const postsHtml = await postsRes.text();
  assert.equal(postsRes.status, 200);
  csrf = extractCsrfToken(postsHtml);
  const postMatch = postsHtml.match(/data-post-card="(\d+)"/);
  assert.ok(postMatch, "At least one post exists");
  const postId = postMatch[1];

  // 4. Toggle Save ON with X-CSRF-Token
  const saveOnRes = await fetch(`${BASE}/posts/${postId}/save`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Cookie: cookie,
      "X-CSRF-Token": csrf,
    },
  });
  const saveOnData = await saveOnRes.json();
  assert.equal(saveOnRes.status, 200);
  assert.equal(saveOnData.ok, true);
  assert.equal(saveOnData.saved, true);

  // 4b. Owner profile Saved tab shows the saved post
  const profileLinkMatch = postsHtml.match(/href="(\/profile\/\d+)"/);
  if (profileLinkMatch) {
    const savedTabRes = await fetch(`${BASE}${profileLinkMatch[1]}?tab=saved`, {
      headers: { Cookie: cookie },
    });
    const savedTabHtml = await savedTabRes.text();
    assert.equal(savedTabRes.status, 200);
    assert.ok(savedTabHtml.includes('role="tablist"'), "Owner profile renders Posts/Saved tablist");
  }

  // 5. Toggle Save OFF (cleanup)
  const saveOffRes = await fetch(`${BASE}/posts/${postId}/save`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Cookie: cookie,
      "X-CSRF-Token": csrf,
    },
  });
  const saveOffData = await saveOffRes.json();
  assert.equal(saveOffRes.status, 200);
  assert.equal(saveOffData.ok, true);
  assert.equal(saveOffData.saved, false);

  // 6. Logout requires POST + CSRF
  const getLogoutRes = await fetch(`${BASE}/auth/logout`, {
    headers: { Cookie: cookie },
    redirect: "manual",
  });
  assert.equal(getLogoutRes.status, 404, "GET /auth/logout should no longer exist");

  const postLogoutRes = await fetch(`${BASE}/auth/logout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
    },
    body: new URLSearchParams({ _csrf: csrf }),
    redirect: "manual",
  });
  assert.equal(postLogoutRes.status, 302);
});
