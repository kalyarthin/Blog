import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync, spawn } from "node:child_process";
import {
  buildAuthorizationUrl,
  exchangeCodeForProfile,
  generateOAuthState,
  generatePkcePair,
  getOAuthConfig,
  isValidOAuthProvider,
  verifyOAuthState,
} from "../lib/oauth.js";

const PORT = "3096";
const ADMIN_PORT = "4096";
const BASE = `http://localhost:${PORT}`;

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

test("isValidOAuthProvider accepts google and facebook only", () => {
  assert.equal(isValidOAuthProvider("google"), true);
  assert.equal(isValidOAuthProvider("facebook"), true);
  assert.equal(isValidOAuthProvider("apple"), false);
  assert.equal(isValidOAuthProvider(""), false);
  assert.equal(isValidOAuthProvider(null), false);
});

test("OAuth state and PKCE helpers generate and verify securely", () => {
  const state = generateOAuthState();
  assert.equal(state.length, 64);
  assert.equal(verifyOAuthState(state, state), true);
  const flipped = `${state.slice(0, -1)}${state.endsWith("0") ? "1" : "0"}`;
  assert.equal(verifyOAuthState(state, flipped), false);
  assert.equal(verifyOAuthState(state, "short"), false);
  assert.equal(verifyOAuthState("", ""), false);

  const pkce = generatePkcePair();
  assert.ok(pkce.codeVerifier.length >= 43);
  assert.ok(pkce.codeChallenge.length >= 43);
  assert.notEqual(pkce.codeVerifier, pkce.codeChallenge);
});

test("buildAuthorizationUrl constructs valid Google and Facebook URLs", () => {
  const prev = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    FACEBOOK_APP_ID: process.env.FACEBOOK_APP_ID,
    FACEBOOK_APP_SECRET: process.env.FACEBOOK_APP_SECRET,
  };

  try {
    process.env.GOOGLE_CLIENT_ID = "google-test-id";
    process.env.GOOGLE_CLIENT_SECRET = "google-test-secret";
    process.env.FACEBOOK_APP_ID = "fb-test-id";
    process.env.FACEBOOK_APP_SECRET = "fb-test-secret";

    assert.equal(getOAuthConfig("google").configured, true);
    assert.equal(getOAuthConfig("facebook").configured, true);

    const googleUrl = new URL(
      buildAuthorizationUrl({
        provider: "google",
        redirectUri: "http://localhost:3000/auth/google/callback",
        state: "state-123",
        codeChallenge: "challenge-abc",
      }),
    );
    assert.equal(googleUrl.origin + googleUrl.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(googleUrl.searchParams.get("client_id"), "google-test-id");
    assert.equal(googleUrl.searchParams.get("state"), "state-123");
    assert.equal(googleUrl.searchParams.get("code_challenge"), "challenge-abc");
    assert.equal(googleUrl.searchParams.get("code_challenge_method"), "S256");

    const fbUrl = new URL(
      buildAuthorizationUrl({
        provider: "facebook",
        redirectUri: "http://localhost:3000/auth/facebook/callback",
        state: "state-456",
      }),
    );
    assert.equal(fbUrl.origin + fbUrl.pathname, "https://www.facebook.com/v20.0/dialog/oauth");
    assert.equal(fbUrl.searchParams.get("client_id"), "fb-test-id");
    assert.equal(fbUrl.searchParams.get("state"), "state-456");
    assert.equal(fbUrl.searchParams.get("scope"), "email,public_profile");
    assert.equal(fbUrl.searchParams.get("auth_type"), "rerequest");
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("exchangeCodeForProfile normalizes Google and Facebook profiles", async () => {
  const prev = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    FACEBOOK_APP_ID: process.env.FACEBOOK_APP_ID,
    FACEBOOK_APP_SECRET: process.env.FACEBOOK_APP_SECRET,
  };

  try {
    process.env.GOOGLE_CLIENT_ID = "g-id";
    process.env.GOOGLE_CLIENT_SECRET = "g-secret";
    process.env.FACEBOOK_APP_ID = "f-id";
    process.env.FACEBOOK_APP_SECRET = "f-secret";

    const googleProfile = await exchangeCodeForProfile({
      provider: "google",
      code: "auth-code",
      redirectUri: "http://localhost:3000/auth/google/callback",
      codeVerifier: "verifier-1",
      fetchImpl: async (url) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "g-access" }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            sub: "google-sub-1",
            email: "OAuth.User@Gmail.com ",
            email_verified: true,
            name: "aria vance",
            picture: "https://example.com/avatar.jpg",
          }),
          { status: 200 },
        );
      },
    });

    assert.deepEqual(googleProfile, {
      provider: "google",
      providerAccountId: "google-sub-1",
      email: "oauth.user@gmail.com",
      emailVerified: true,
      name: "aria vance",
      avatarUrl: "https://example.com/avatar.jpg",
    });

    const fbProfile = await exchangeCodeForProfile({
      provider: "facebook",
      code: "fb-code",
      redirectUri: "http://localhost:3000/auth/facebook/callback",
      fetchImpl: async (url) => {
        if (String(url).includes("oauth/access_token")) {
          return new Response(JSON.stringify({ access_token: "fb-access" }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            id: "fb-id-99",
            name: "Maya Lin",
            email: "Maya@Example.com",
            picture: { data: { url: "https://example.com/fb.jpg" } },
          }),
          { status: 200 },
        );
      },
    });

    assert.deepEqual(fbProfile, {
      provider: "facebook",
      providerAccountId: "fb-id-99",
      email: "maya@example.com",
      emailVerified: true,
      name: "Maya Lin",
      avatarUrl: "https://example.com/fb.jpg",
    });
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("findOrCreateOAuthUser creates passwordless user and links second provider", () => {
  const script = `
    import ${JSON.stringify(pathToFileURL(path.resolve("node_modules/dotenv/config.js")).href)};
    import assert from "node:assert/strict";
    import prisma, { closeDatabasePool } from ${JSON.stringify(pathToFileURL(path.resolve("lib/prisma.js")).href)};
    import { findOrCreateOAuthUser } from ${JSON.stringify(pathToFileURL(path.resolve("models/userModel.js")).href)};

    const uniqueEmail = "oauth-test-" + Date.now() + "@gmail.com";
    let createdUserId = null;
    let fbFallbackUserId = null;
    try {
      const first = await findOrCreateOAuthUser({
        provider: "google",
        providerAccountId: "g-" + Date.now(),
        email: uniqueEmail,
        emailVerified: true,
        name: "elena style",
        avatarUrl: "https://example.com/elena.jpg",
      });
      assert.equal(first.isNewUser, true);
      assert.equal(first.user.email, uniqueEmail);
      assert.equal(first.user.username, "Elena Style");
      createdUserId = first.user.id;

      const linked = await findOrCreateOAuthUser({
        provider: "facebook",
        providerAccountId: "fb-" + Date.now(),
        email: uniqueEmail,
        emailVerified: true,
        name: "Elena Style",
        avatarUrl: null,
      });
      assert.equal(linked.isNewUser, false);
      assert.equal(linked.user.id, createdUserId);

      const accounts = await prisma.oAuthAccount.findMany({
        where: { userId: createdUserId },
        orderBy: { provider: "asc" },
      });
      assert.equal(accounts.length, 2);
      assert.deepEqual(accounts.map((a) => a.provider), ["facebook", "google"]);

      const fbIdNoEmail = "fb-no-email-" + Date.now();
      const fbFallback = await findOrCreateOAuthUser({
        provider: "facebook",
        providerAccountId: fbIdNoEmail,
        email: "",
        emailVerified: false,
        name: "No Email User",
        avatarUrl: null,
      });
      assert.equal(fbFallback.isNewUser, true);
      assert.equal(fbFallback.user.email, \`facebook-\${fbIdNoEmail}@oauth.local\`);
      fbFallbackUserId = fbFallback.user.id;
    } finally {
      if (createdUserId) {
        await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
      }
      if (fbFallbackUserId) {
        await prisma.user.delete({ where: { id: fbFallbackUserId } }).catch(() => {});
      }
      await closeDatabasePool();
    }
  `;

  const tmpFile = path.join(os.tmpdir(), `oauth-db-test-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, script, "utf8");
  try {
    execFileSync("npx", ["--no-install", "tsx", tmpFile], {
      shell: process.platform === "win32",
      stdio: "inherit",
    });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test("OAuth HTTP routes handle unconfigured & configured flows safely", async (t) => {
  let unconfiguredServer;
  let configuredServer;

  const startApp = (extraEnv, port, adminPort) =>
    new Promise((resolve, reject) => {
      const isWin = process.platform === "win32";
      const child = spawn("npx", ["--no-install", "tsx", "app.js"], {
        env: { ...process.env, PORT: port, ADMIN_PORT: adminPort, ...extraEnv },
        shell: isWin,
        detached: !isWin,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const timeout = setTimeout(() => reject(new Error("Server startup timed out")), 30000);
      child.stdout.on("data", (d) => {
        if (d.toString().includes("Server is running")) {
          clearTimeout(timeout);
          resolve(child);
        }
      });
      child.stderr.on("data", (d) => {
        process.stderr.write(d.toString());
      });
    });

  const stopApp = (child) => {
    if (!child?.pid) return;
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { shell: true });
    } else {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }
  };

  t.after(() => {
    stopApp(unconfiguredServer);
    stopApp(configuredServer);
  });

  await t.test("unconfigured provider shows clear setup message on login page", async () => {
    unconfiguredServer = await startApp(
      {
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "",
        FACEBOOK_APP_ID: "",
        FACEBOOK_APP_SECRET: "",
      },
      PORT,
      ADMIN_PORT,
    );

    const loginRes = await fetch(`${BASE}/auth/login`);
    const loginHtml = await loginRes.text();
    assert.equal(loginRes.status, 200);
    assert.ok(loginHtml.includes('href="/auth/google"'));
    assert.ok(loginHtml.includes('href="/auth/facebook"'));

    const oauthRes = await fetch(`${BASE}/auth/google`, { redirect: "manual" });
    assert.equal(oauthRes.status, 302);
    assert.equal(oauthRes.headers.get("location"), "/auth/login");

    const cookie = mergeCookies("", oauthRes.headers.getSetCookie?.() || oauthRes.headers.get("set-cookie"));
    const afterRes = await fetch(`${BASE}/auth/login`, { headers: { Cookie: cookie } });
    const afterHtml = await afterRes.text();
    assert.ok(afterHtml.includes("Google sign-in is not configured yet"));

    stopApp(unconfiguredServer);
    unconfiguredServer = null;
  });

  await t.test("configured provider redirects to Google and rejects invalid callback state", async () => {
    const port2 = "3095";
    const adminPort2 = "4095";
    const base2 = `http://localhost:${port2}`;

    configuredServer = await startApp(
      {
        GOOGLE_CLIENT_ID: "test-google-client-id",
        GOOGLE_CLIENT_SECRET: "test-google-client-secret",
        FACEBOOK_APP_ID: "test-fb-app-id",
        FACEBOOK_APP_SECRET: "test-fb-app-secret",
        OAUTH_CALLBACK_BASE_URL: "",
      },
      port2,
      adminPort2,
    );

    const startRes = await fetch(`${base2}/auth/google`, { redirect: "manual" });
    assert.equal(startRes.status, 302);
    const location = startRes.headers.get("location") || "";
    assert.ok(location.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"));
    const parsed = new URL(location);
    assert.equal(parsed.searchParams.get("client_id"), "test-google-client-id");
    assert.equal(parsed.searchParams.get("redirect_uri"), `${base2}/auth/google/callback`);
    assert.ok(parsed.searchParams.get("state"));
    assert.ok(parsed.searchParams.get("code_challenge"));

    const cookie = mergeCookies("", startRes.headers.getSetCookie?.() || startRes.headers.get("set-cookie"));
    const badCallbackRes = await fetch(`${base2}/auth/google/callback?state=wrong-state&code=abc`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });
    assert.equal(badCallbackRes.status, 302);
    assert.equal(badCallbackRes.headers.get("location"), "/auth/login");

    const loginAfter = await fetch(`${base2}/auth/login`, { headers: { Cookie: cookie } });
    const htmlAfter = await loginAfter.text();
    assert.ok(htmlAfter.includes("expired or failed verification"));

    stopApp(configuredServer);
    configuredServer = null;
  });
});
