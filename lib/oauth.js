import crypto from "crypto";

export const OAUTH_PROVIDERS = {
  google: {
    id: "google",
    label: "Google",
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scopes: ["openid", "email", "profile"],
    usesPkce: true,
  },
  facebook: {
    id: "facebook",
    label: "Facebook",
    clientIdEnv: "FACEBOOK_APP_ID",
    clientSecretEnv: "FACEBOOK_APP_SECRET",
    authorizeUrl: "https://www.facebook.com/v20.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v20.0/oauth/access_token",
    userInfoUrl: "https://graph.facebook.com/v20.0/me",
    scopes: ["email", "public_profile"],
    usesPkce: false,
  },
};

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function isValidOAuthProvider(provider) {
  return typeof provider === "string" && Object.hasOwn(OAUTH_PROVIDERS, provider);
}

export function getOAuthConfig(provider) {
  if (!isValidOAuthProvider(provider)) return null;
  const meta = OAUTH_PROVIDERS[provider];
  const clientId = (process.env[meta.clientIdEnv] || "").trim();
  const clientSecret = (process.env[meta.clientSecretEnv] || "").trim();

  return {
    ...meta,
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function getOAuthCallbackUrl(req, provider) {
  const configuredBase = (process.env.OAUTH_CALLBACK_BASE_URL || process.env.APP_URL || "").trim();
  if (configuredBase) {
    return `${configuredBase.replace(/\/+$/, "")}/auth/${provider}/callback`;
  }
  const host = req.get("host") || "localhost:3000";
  return `${req.protocol}://${host}/auth/${provider}/callback`;
}

export function generateOAuthState() {
  return crypto.randomBytes(32).toString("hex");
}

export function generatePkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function verifyOAuthState(expected, actual) {
  if (typeof expected !== "string" || typeof actual !== "string" || !expected || !actual) {
    return false;
  }
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function buildAuthorizationUrl({ provider, redirectUri, state, codeChallenge }) {
  const config = getOAuthConfig(provider);
  if (!config || !config.configured) {
    throw new Error(`OAuth provider "${provider}" is not configured.`);
  }

  const url = new URL(config.authorizeUrl);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  const scopeSeparator = provider === "facebook" ? "," : " ";
  url.searchParams.set("scope", config.scopes.join(scopeSeparator));
  url.searchParams.set("state", state);

  if (provider === "google") {
    url.searchParams.set("prompt", "select_account");
    if (codeChallenge) {
      url.searchParams.set("code_challenge", codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
    }
  } else if (provider === "facebook") {
    url.searchParams.set("auth_type", "rerequest");
  }

  return url.toString();
}

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

async function fetchJson(fetchImpl, url, options = {}) {
  const response = await fetchImpl(url, options);
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!response.ok) {
    const detail = data?.error_description || data?.error?.message || data?.error || response.statusText;
    throw new Error(`OAuth HTTP ${response.status}: ${detail}`);
  }
  return data;
}

export async function exchangeCodeForProfile({
  provider,
  code,
  redirectUri,
  codeVerifier,
  fetchImpl = fetch,
}) {
  const config = getOAuthConfig(provider);
  if (!config || !config.configured) {
    throw new Error(`OAuth provider "${provider}" is not configured.`);
  }

  if (provider === "google") {
    const body = new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });
    if (codeVerifier) {
      body.set("code_verifier", codeVerifier);
    }

    const tokenData = await fetchJson(fetchImpl, config.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!tokenData.access_token) {
      throw new Error("Google OAuth did not return an access token.");
    }

    const profile = await fetchJson(fetchImpl, config.userInfoUrl, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!profile.sub) {
      throw new Error("Google profile is missing user identifier.");
    }

    return {
      provider: "google",
      providerAccountId: String(profile.sub),
      email: normalizeEmail(profile.email),
      emailVerified: Boolean(profile.email_verified),
      name: typeof profile.name === "string" ? profile.name.trim() : "",
      avatarUrl: typeof profile.picture === "string" ? profile.picture : null,
    };
  }

  if (provider === "facebook") {
    const tokenUrl = new URL(config.tokenUrl);
    tokenUrl.searchParams.set("client_id", config.clientId);
    tokenUrl.searchParams.set("client_secret", config.clientSecret);
    tokenUrl.searchParams.set("redirect_uri", redirectUri);
    tokenUrl.searchParams.set("code", code);

    const tokenData = await fetchJson(fetchImpl, tokenUrl.toString());
    if (!tokenData.access_token) {
      throw new Error("Facebook OAuth did not return an access token.");
    }

    const profileUrl = new URL(config.userInfoUrl);
    profileUrl.searchParams.set("fields", "id,name,email,picture.type(large)");

    const profile = await fetchJson(fetchImpl, profileUrl.toString(), {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!profile.id) {
      throw new Error("Facebook profile is missing user identifier.");
    }

    return {
      provider: "facebook",
      providerAccountId: String(profile.id),
      email: normalizeEmail(profile.email),
      emailVerified: Boolean(profile.email),
      name: typeof profile.name === "string" ? profile.name.trim() : "",
      avatarUrl: typeof profile.picture?.data?.url === "string" ? profile.picture.data.url : null,
    };
  }

  throw new Error(`Unsupported OAuth provider: ${provider}`);
}
