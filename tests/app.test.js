import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { resolvePublicBaseUrl, resolvePublicImageUrl } from "../lib/urlHelper.js";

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
  assert.ok(html.includes('<meta property="og:title"'), "Home page should render og:title");
  assert.ok(html.includes('<meta property="og:description"'), "Home page should render og:description");
  assert.ok(html.includes('<meta property="og:image"'), "Home page should render og:image");
  assert.ok(html.includes('<meta property="og:url"'), "Home page should render og:url");
  assert.ok(html.includes('<meta name="public-base-url"'), "Home page should render public-base-url meta tag");
  assert.ok(!/Read Post\s*</.test(html), "Home page must not render Read Post buttons on cards");
  assert.ok(!html.includes("data-hide-post-btn"), "Non-owners must not see Delete button in ... menu");
  assert.ok(!html.includes("data-confirm-delete"), "Home page must not render Delete button in ... menu");
  assert.ok(!html.includes("/posts/edit/"), "Home page must not render Edit buttons");
});

test("Open Graph URL and image helpers resolve production base URLs and verify public images", async () => {
  const prevAppUrl = process.env.APP_URL;
  try {
    process.env.APP_URL = "https://blog.example.com/";
    assert.equal(resolvePublicBaseUrl(null), "https://blog.example.com");

    delete process.env.APP_URL;
    const proxiedReq = {
      protocol: "http",
      get: (h) => {
        if (h === "x-forwarded-proto") return "https";
        if (h === "x-forwarded-host") return "editorial.example.com";
        if (h === "host") return "localhost:3000";
        return "";
      },
    };
    assert.equal(resolvePublicBaseUrl(proxiedReq), "https://editorial.example.com");

    assert.equal(
      resolvePublicImageUrl("/images/featured-luxury.jpg", "https://blog.example.com"),
      "https://blog.example.com/images/featured-luxury.jpg",
    );
    assert.equal(
      resolvePublicImageUrl("data:image/png;base64,AAA", "https://blog.example.com"),
      "https://blog.example.com/images/featured-luxury.jpg",
    );
    assert.equal(
      resolvePublicImageUrl("/images/does-not-exist.jpg", "https://blog.example.com"),
      "https://blog.example.com/images/featured-luxury.jpg",
    );
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
  }

  // Verify the resolved default og:image path is served publicly with 200 OK
  const imgRes = await fetch(`${BASE}/images/blog-hero-editorial.jpg`);
  assert.equal(imgRes.status, 200);
  const luxuryImgRes = await fetch(`${BASE}/images/featured-luxury.jpg`);
  assert.equal(luxuryImgRes.status, 200);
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

test("Unauthenticated GET /posts/new redirects to login and studio assets return 200", async () => {
  const gateRes = await fetch(`${BASE}/posts/new`, { redirect: "manual" });
  assert.equal(gateRes.status, 302);
  assert.ok((gateRes.headers.get("location") || "").includes("/auth/login"));

  const [cssRes, jsRes] = await Promise.all([
    fetch(`${BASE}/css/post-editor.css`),
    fetch(`${BASE}/js/post-editor.js`),
  ]);
  assert.equal(cssRes.status, 200);
  assert.equal(jsRes.status, 200);
});

test("Post Studio create, XSS sanitization, rich render, edit hydration, and delete lifecycle", async () => {
  // 1. Login
  const loginPageRes = await fetch(`${BASE}/auth/login`);
  const loginPageHtml = await loginPageRes.text();
  let cookie = mergeCookies("", loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"));
  let csrf = extractCsrfToken(loginPageHtml);

  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf, email: "sulin@gmail.com", password: "123456" }),
    redirect: "manual",
  });
  assert.equal(loginRes.status, 302);
  cookie = mergeCookies(cookie, loginRes.headers.getSetCookie?.() || loginRes.headers.get("set-cookie"));

  // 2. Load /posts/new studio
  const studioRes = await fetch(`${BASE}/posts/new`, { headers: { Cookie: cookie } });
  const studioHtml = await studioRes.text();
  assert.equal(studioRes.status, 200);
  assert.ok(studioHtml.includes("data-post-studio-form"), "Studio form should render");
  assert.ok(studioHtml.includes('id="richEditorCanvas"'), "Rich editor canvas should render");
  assert.ok(studioHtml.includes("/css/post-editor.css"), "Studio CSS should be linked");
  assert.ok(studioHtml.includes("/js/post-editor.js"), "Studio JS should be linked");
  // Accessibility regression checks (WCAG 2.2 AA semantics)
  assert.ok(studioHtml.includes("<h1 "), "Studio should have a single h1 landmark heading");
  assert.ok(studioHtml.includes('href="#title"'), "Studio should include a skip-to-editor link");
  assert.ok(studioHtml.includes('role="tabpanel"'), "Studio tabs should pair with role=tabpanel");
  assert.ok(studioHtml.includes('id="studioLiveRegion"'), "Studio should include an aria-live announcer");
  assert.ok(!studioHtml.includes('<div class="studio-widget-card"'), "Widget cards must use native <button> elements, not <div>");
  assert.ok(studioHtml.includes('<label for="title"'), "Title input should have an explicit <label>");
  csrf = extractCsrfToken(studioHtml);

  // 3. Reject empty HTML content (<p><br></p>)
  const emptyRes = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({
      _csrf: csrf,
      title: "QA Empty Body Check",
      category: "Luxury",
      visibility: "ONLY_ME",
      content: "<p><br></p>",
    }),
  });
  assert.equal(emptyRes.status, 400);

  // 4. Create rich post with XSS payload (ONLY_ME so it stays private)
  const uniqueTitle = `QA Studio Rich Post ${Date.now()}`;
  const createRes = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({
      _csrf: csrf,
      title: uniqueTitle,
      subtitle: "Elementor-style rich editorial test",
      category: "Luxury",
      visibility: "ONLY_ME",
      tags: "Cashmere, QA",
      content: '<p class="ed-dropcap">Editorial opening.</p><script>alert("xss")</script><blockquote class="ed-quote">“Tested.”</blockquote>',
    }),
    redirect: "manual",
  });
  assert.equal(createRes.status, 302);
  const profileLocation = createRes.headers.get("location") || "";
  assert.ok(profileLocation.startsWith("/profile/"));

  // 5. Find created post ID on profile
  const profileRes = await fetch(`${BASE}${profileLocation}`, { headers: { Cookie: cookie } });
  const profileHtml = await profileRes.text();
  assert.equal(profileRes.status, 200);
  const idMatch = profileHtml.match(new RegExp(`href="/posts/(\\d+)"[^>]*>\\s*${uniqueTitle}`));
  assert.ok(idMatch, "Created post should appear on author profile");
  const createdId = idMatch[1];

  // 6. Verify /posts/:id renders sanitized rich HTML without <script> and includes OpenGraph tags
  const showRes = await fetch(`${BASE}/posts/${createdId}`, { headers: { Cookie: cookie } });
  const showHtml = await showRes.text();
  assert.equal(showRes.status, 200);
  assert.ok(showHtml.includes('class="ed-dropcap"'), "Rich dropcap class preserved");
  assert.ok(showHtml.includes('class="ed-quote"'), "Rich quote class preserved");
  assert.ok(!showHtml.includes('alert("xss")'), "XSS script payload must be stripped");
  assert.ok(showHtml.includes(`<meta property="og:title" content="${uniqueTitle}"`), "og:title present");
  assert.ok(showHtml.includes(`<meta property="og:description" content="Elementor-style rich editorial test"`), "og:description present");
  assert.match(showHtml, /<meta property="og:image" content="https?:\/\/[^"]+\/images\/featured-luxury\.jpg"/, "og:image fallback present");
  assert.ok(showHtml.includes(`/posts/edit/${createdId}`), "Owner sees Edit button on post detail page");
  assert.equal(showHtml.split(`/posts/edit/${createdId}`).length - 1, 1, "Edit button appears only once (not duplicated in More Options)");
  assert.ok(showHtml.includes(`/posts/delete/${createdId}`), "Owner sees Delete button on post detail page");
  assert.ok(!profileHtml.includes(`/posts/edit/${createdId}`), "Owner profile list must not render Edit button");
  assert.ok(!profileHtml.includes(`/posts/delete/${createdId}`), "Owner profile list must not render Delete button");

  // 6b. Verify another user viewing a public post detail page does NOT see Edit or Delete buttons,
  //     and CAN repost the post to their profile & wall
  const postsListHtml = await (await fetch(`${BASE}/posts`, { headers: { Cookie: cookie } })).text();
  assert.ok(!/Read Post\s*</.test(postsListHtml), "Posts list must not render Read Post buttons");
  const otherPostMatch = postsListHtml.match(/href="\/posts\/(\d+)"/);
  assert.ok(otherPostMatch, "Expected at least one public post on /posts");
  const otherPostId = otherPostMatch[1];

  const otherShowHtml = await (await fetch(`${BASE}/posts/${otherPostId}`, { headers: { Cookie: cookie } })).text();
  assert.ok(!otherShowHtml.includes("/posts/edit/"), "Non-owner must not see Edit button on post detail page");
  assert.ok(!otherShowHtml.includes("/posts/delete/"), "Non-owner must not see Delete button on post detail page");
  assert.ok(otherShowHtml.includes(`action="/posts/${otherPostId}/repost"`), "Logged-in user sees Repost option on other user's post");
  assert.equal(otherShowHtml.split(`action="/posts/${otherPostId}/repost"`).length - 1, 1, "Repost appears only once (in More Options)");

  const repostRes = await fetch(`${BASE}/posts/${otherPostId}/repost`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf, redirectTo: profileLocation }),
    redirect: "manual",
  });
  assert.equal(repostRes.status, 302);
  const afterRepostProfileHtml = await (await fetch(`${BASE}${profileLocation}`, { headers: { Cookie: cookie } })).text();
  assert.ok(afterRepostProfileHtml.includes("Reposted from"), "Reposted story appears on user's profile");
  assert.ok(afterRepostProfileHtml.includes('class="img-fluid rounded-3 w-100 post-full-img"'), "Reposted story preserves image on user's profile");
  const repostIdMatch = afterRepostProfileHtml.match(/href="\/posts\/(\d+)"[^>]*>[\s\S]*?Reposted from/);
  if (repostIdMatch) {
    await fetch(`${BASE}/posts/delete/${repostIdMatch[1]}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
      body: new URLSearchParams({ _csrf: csrf, redirectTo: profileLocation }),
      redirect: "manual",
    });
  }

  // 7. Verify /posts/edit/:id hydrates Edit Studio
  const editRes = await fetch(`${BASE}/posts/edit/${createdId}`, { headers: { Cookie: cookie } });
  const editHtml = await editRes.text();
  assert.equal(editRes.status, 200);
  assert.ok(editHtml.includes("data-post-studio-form"), "Edit page uses Post Studio");
  assert.ok(editHtml.includes("ed-dropcap"), "Edit studio hydrates saved HTML");
  csrf = extractCsrfToken(editHtml);

  // 8. Cleanup: delete test post
  const delRes = await fetch(`${BASE}/posts/delete/${createdId}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf, redirectTo: profileLocation }),
    redirect: "manual",
  });
  assert.equal(delRes.status, 302);
});

test("Self-follow is hidden and blocked while other users can still follow", async () => {
  // 1. Login as sulin@gmail.com
  const loginPageRes = await fetch(`${BASE}/auth/login`);
  const loginPageHtml = await loginPageRes.text();
  let cookie = mergeCookies("", loginPageRes.headers.getSetCookie?.() || loginPageRes.headers.get("set-cookie"));
  let csrf = extractCsrfToken(loginPageHtml);

  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf, email: "sulin@gmail.com", password: "123456" }),
    redirect: "manual",
  });
  assert.equal(loginRes.status, 302);
  cookie = mergeCookies(cookie, loginRes.headers.getSetCookie?.() || loginRes.headers.get("set-cookie"));

  // Find own profile ID from navbar link
  const homeHtml = await (await fetch(`${BASE}/`, { headers: { Cookie: cookie } })).text();
  const selfProfileMatch = homeHtml.match(/href="\/profile\/(\d+)"/);
  assert.ok(selfProfileMatch, "Own profile link should exist in navbar");
  const selfId = selfProfileMatch[1];

  // 2. Own profile must NOT render Follow button, and POST /profile/:id/follow must return 400
  const ownProfileHtml = await (await fetch(`${BASE}/profile/${selfId}`, { headers: { Cookie: cookie } })).text();
  assert.ok(!ownProfileHtml.includes('id="followToggleBtn"'), "Follow button must not appear on own profile");
  csrf = extractCsrfToken(ownProfileHtml);

  const selfFollowRes = await fetch(`${BASE}/profile/${selfId}/follow`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: new URLSearchParams({ _csrf: csrf }),
    redirect: "manual",
  });
  assert.equal(selfFollowRes.status, 302, "Self-follow POST redirects back with error flash");
  const afterSelfFollowHtml = await (await fetch(`${BASE}/profile/${selfId}`, { headers: { Cookie: cookie } })).text();
  assert.ok(afterSelfFollowHtml.includes("You cannot follow yourself."), "Self-follow error flash is shown");

  // 3. Another user (kalyarmin) visiting sulin's profile MUST see the Follow button and be able to follow
  const loginPage2 = await fetch(`${BASE}/auth/login`);
  const loginHtml2 = await loginPage2.text();
  let cookie2 = mergeCookies("", loginPage2.headers.getSetCookie?.() || loginPage2.headers.get("set-cookie"));
  const csrf2 = extractCsrfToken(loginHtml2);

  const loginRes2 = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie2 },
    body: new URLSearchParams({ _csrf: csrf2, email: "kalyarmin@gmail.com", password: "123456" }),
    redirect: "manual",
  });
  assert.equal(loginRes2.status, 302);
  cookie2 = mergeCookies(cookie2, loginRes2.headers.getSetCookie?.() || loginRes2.headers.get("set-cookie"));

  const otherViewHtml = await (await fetch(`${BASE}/profile/${selfId}`, { headers: { Cookie: cookie2 } })).text();
  assert.ok(otherViewHtml.includes('id="followToggleBtn"'), "Follow button must appear when another user views profile");
  const csrfOther = extractCsrfToken(otherViewHtml);

  const followOtherRes = await fetch(`${BASE}/profile/${selfId}/follow`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie2 },
    body: new URLSearchParams({ _csrf: csrfOther }),
    redirect: "manual",
  });
  assert.equal(followOtherRes.status, 302, "Other user follow POST should succeed");

  // Toggle back to clean up the test follow request
  const cleanupRes = await fetch(`${BASE}/profile/${selfId}/follow`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie2 },
    body: new URLSearchParams({ _csrf: csrfOther }),
    redirect: "manual",
  });
  assert.equal(cleanupRes.status, 302);
});
