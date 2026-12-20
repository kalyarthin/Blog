import bcrypt from "bcryptjs";
import { parseImageUrl } from "../lib/validators.js";
import {
  OAUTH_STATE_TTL_MS,
  buildAuthorizationUrl,
  exchangeCodeForProfile,
  generateOAuthState,
  generatePkcePair,
  getOAuthCallbackUrl,
  getOAuthConfig,
  isValidOAuthProvider,
  verifyOAuthState,
} from "../lib/oauth.js";
import {
  createUser,
  findOrCreateOAuthUser,
  findUserByEmail,
  formatTitleCase,
  recordUserLogin,
} from "../models/userModel.js";
import { extractRequestMeta, recordActivityLog } from "../models/activityLogModel.js";

const GMAIL_REGEX = /^[^\s@]+@gmail\.com$/i;

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function validateAuthInput({
  username,
  email,
  password,
  avatarUrl,
  acceptTerms,
  isRegister,
}) {
  const cleanEmail = normalizeEmail(email);
  const cleanUsername = formatTitleCase(username);
  const rawPassword = typeof password === "string" ? password : "";
  const urlCheck = isRegister ? parseImageUrl(avatarUrl) : { ok: true, value: null };

  if (isRegister && !urlCheck.ok) {
    return {
      ok: false,
      error: urlCheck.error,
      cleanEmail,
      cleanUsername,
      cleanAvatarUrl: urlCheck.value,
    };
  }

  if (isRegister && cleanUsername.length < 2) {
    return {
      ok: false,
      error: "Name must be at least 2 characters long.",
      cleanEmail,
      cleanUsername,
      cleanAvatarUrl: urlCheck.value || "",
    };
  }

  if (!GMAIL_REGEX.test(cleanEmail)) {
    return {
      ok: false,
      error: "Email must include @ and gmail.com (e.g. name@gmail.com).",
      cleanEmail,
      cleanUsername,
      cleanAvatarUrl: urlCheck.value || "",
    };
  }

  if (rawPassword.length < 6) {
    return {
      ok: false,
      error: "Password must be at least 6 characters long.",
      cleanEmail,
      cleanUsername,
      cleanAvatarUrl: urlCheck.value || "",
    };
  }

  if (isRegister && !acceptTerms) {
    return {
      ok: false,
      error: "Please accept the Terms & Privacy Policy before creating an account.",
      cleanEmail,
      cleanUsername,
      cleanAvatarUrl: urlCheck.value || "",
    };
  }

  return {
    ok: true,
    cleanEmail,
    cleanUsername,
    cleanAvatarUrl: urlCheck.value,
    rawPassword,
  };
}

function saveAndRedirect(req, res, url) {
  if (!req.session) return res.redirect(url);
  return req.session.save((err) => {
    if (err) console.error("Session save error before redirect:", err);
    return res.redirect(url);
  });
}

function setSessionUser(req, user) {
  req.session.userId = user.id;
  req.session.username = formatTitleCase(user.username);
  req.session.email = user.email;
  req.session.avatarUrl = user.avatarUrl || null;
  req.session.role = user.role;
}

async function completeUserSignIn(req, res, user, statusMessage) {
  try {
    await recordUserLogin(user.id);
  } catch (err) {
    console.error("Failed to record user login timestamp:", err);
  }

  const reqMeta = extractRequestMeta(req);
  void recordActivityLog({
    ...reqMeta,
    actorId: user.id,
    actorEmail: user.email,
    actorName: formatTitleCase(user.username),
    targetUserId: user.id,
    action: "USER_LOGIN",
    entityType: "AUTH",
    entityId: user.id,
    summary: `${formatTitleCase(user.username)} signed in.`,
  });

  const preservedLang = req.session.lang;
  return req.session.regenerate((regenErr) => {
    if (regenErr) {
      console.error("Session regenerate error:", regenErr);
    }
    if (preservedLang) req.session.lang = preservedLang;
    setSessionUser(req, user);
    req.session.status = statusMessage || `Signed in as ${formatTitleCase(user.username)}.`;
    return req.session.save((saveErr) => {
      if (saveErr) {
        console.error("Session save error after sign-in:", saveErr);
      }
      return res.redirect("/");
    });
  });
}

export function showLoginPage(_req, res) {
  return res.render("auth/login", {
    title: "Login",
    formData: {},
  });
}

export async function login(req, res) {
  const validation = validateAuthInput({
    email: req.body.email,
    password: req.body.password,
    isRegister: false,
  });

  if (!validation.ok) {
    return res.status(400).render("auth/login", {
      title: "Login",
      error: validation.error,
      formData: { email: validation.cleanEmail },
    });
  }

  try {
    const user = await findUserByEmail(validation.cleanEmail);
    if (!user) {
      return res.status(401).render("auth/login", {
        title: "Login",
        error: "Gmail and password does not match!",
        registerPath: "/auth/register",
        formData: { email: validation.cleanEmail },
      });
    }

    if (!user.password) {
      return res.status(401).render("auth/login", {
        title: "Login",
        error: "This account uses social sign-in. Please continue with Google or Facebook.",
        formData: { email: validation.cleanEmail },
      });
    }

    const isMatch = await bcrypt.compare(validation.rawPassword, user.password);
    if (!isMatch) {
      return res.status(401).render("auth/login", {
        title: "Login",
        error: "Gmail and password does not match!",
        formData: { email: validation.cleanEmail },
      });
    }

    return completeUserSignIn(
      req,
      res,
      user,
      `Signed in as ${formatTitleCase(user.username)}.`,
    );
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).render("auth/login", {
      title: "Login",
      error: "Unable to sign in right now. Please try again.",
      formData: { email: validation.cleanEmail },
    });
  }
}

export function showRegisterPage(_req, res) {
  return res.render("auth/register", {
    title: "Register",
    formData: {},
  });
}

export async function register(req, res) {
  const validation = validateAuthInput({
    username: req.body.username,
    email: req.body.email,
    password: req.body.password,
    avatarUrl: req.body.avatarUrl,
    acceptTerms: req.body.acceptTerms,
    isRegister: true,
  });

  if (!validation.ok) {
    return res.status(400).render("auth/register", {
      title: "Register",
      error: validation.error,
      formData: {
        username: validation.cleanUsername,
        email: validation.cleanEmail,
        avatarUrl: validation.cleanAvatarUrl,
        acceptTerms: Boolean(req.body.acceptTerms),
      },
    });
  }

  try {
    const existingUser = await findUserByEmail(validation.cleanEmail);
    if (existingUser) {
      return res.status(409).render("auth/register", {
        title: "Register",
        error:
          "This Gmail is already registered. You do not need to register again—please sign in.",
        loginPath: "/auth/login",
        formData: {
          username: validation.cleanUsername,
          email: validation.cleanEmail,
          avatarUrl: validation.cleanAvatarUrl || "",
          acceptTerms: true,
        },
      });
    }

    const hashedPassword = await bcrypt.hash(validation.rawPassword, 10);
    const newUser = await createUser({
      username: validation.cleanUsername,
      email: validation.cleanEmail,
      password: hashedPassword,
      avatarUrl: validation.cleanAvatarUrl,
    });

    const reqMeta = extractRequestMeta(req);
    void recordActivityLog({
      ...reqMeta,
      actorId: newUser.id,
      actorEmail: newUser.email,
      actorName: formatTitleCase(newUser.username),
      targetUserId: newUser.id,
      action: "USER_REGISTER",
      entityType: "USER",
      entityId: newUser.id,
      summary: `${formatTitleCase(newUser.username)} registered a new account.`,
    });

    req.session.status = "Account created successfully! Please sign in.";
    return res.redirect("/auth/login");
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).render("auth/register", {
        title: "Register",
        error:
          "This Gmail is already registered. You do not need to register again—please sign in.",
        loginPath: "/auth/login",
        formData: {
          username: validation.cleanUsername,
          email: validation.cleanEmail,
          avatarUrl: validation.cleanAvatarUrl || "",
          acceptTerms: true,
        },
      });
    }
    console.error("Registration error:", error);
    return res.status(500).render("auth/register", {
      title: "Register",
      error: "Unable to create account right now. Please try again.",
      formData: {
        username: validation.cleanUsername,
        email: validation.cleanEmail,
        avatarUrl: validation.cleanAvatarUrl || "",
        acceptTerms: Boolean(req.body.acceptTerms),
      },
    });
  }
}

export function startOAuthLogin(req, res) {
  const { provider } = req.params;
  if (!isValidOAuthProvider(provider)) {
    return res.status(404).redirect("/auth/login");
  }

  const config = getOAuthConfig(provider);
  if (!config || !config.configured) {
    req.session.authError = `${config?.label || "Social"} sign-in is not configured yet. Please add ${config?.clientIdEnv} and ${config?.clientSecretEnv} to your .env file.`;
    return saveAndRedirect(req, res, "/auth/login");
  }

  const state = generateOAuthState();
  const pkce = config.usesPkce ? generatePkcePair() : null;
  req.session.oauth = {
    provider,
    state,
    codeVerifier: pkce ? pkce.codeVerifier : null,
    createdAt: Date.now(),
  };

  const redirectUri = getOAuthCallbackUrl(req, provider);
  const authUrl = buildAuthorizationUrl({
    provider,
    redirectUri,
    state,
    codeChallenge: pkce ? pkce.codeChallenge : null,
  });

  return req.session.save((err) => {
    if (err) {
      console.error("Failed to save OAuth state in session:", err);
      req.session.authError = `Unable to start ${config.label} sign-in right now.`;
      return res.redirect("/auth/login");
    }
    return res.redirect(authUrl);
  });
}

export async function handleOAuthCallback(req, res) {
  const { provider } = req.params;
  if (!isValidOAuthProvider(provider)) {
    return res.status(404).redirect("/auth/login");
  }

  const config = getOAuthConfig(provider);
  const oauthSession = req.session.oauth;
  delete req.session.oauth;

  if (req.query.error) {
    req.session.authError = `${config.label} sign-in was cancelled or denied.`;
    return saveAndRedirect(req, res, "/auth/login");
  }

  const isExpired =
    !oauthSession ||
    typeof oauthSession.createdAt !== "number" ||
    Date.now() - oauthSession.createdAt > OAUTH_STATE_TTL_MS;

  if (
    isExpired ||
    oauthSession.provider !== provider ||
    !verifyOAuthState(oauthSession.state, req.query.state)
  ) {
    req.session.authError = "Your sign-in session expired or failed verification. Please try again.";
    return saveAndRedirect(req, res, "/auth/login");
  }

  const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
  if (!code) {
    req.session.authError = `${config.label} did not return an authorization code.`;
    return saveAndRedirect(req, res, "/auth/login");
  }

  try {
    const redirectUri = getOAuthCallbackUrl(req, provider);
    const profile = await exchangeCodeForProfile({
      provider,
      code,
      redirectUri,
      codeVerifier: oauthSession.codeVerifier || null,
    });

    const result = await findOrCreateOAuthUser(profile);
    if (result.error === "EMAIL_REQUIRED") {
      req.session.authError = `Your ${config.label} account did not share an email address. Please allow email permission or sign in with Gmail.`;
      return saveAndRedirect(req, res, "/auth/login");
    }
    if (result.error === "EMAIL_NOT_VERIFIED") {
      req.session.authError = `Your ${config.label} email is not verified, so it cannot be linked to an existing account.`;
      return saveAndRedirect(req, res, "/auth/login");
    }

    return completeUserSignIn(
      req,
      res,
      result.user,
      `Signed in with ${config.label} as ${formatTitleCase(result.user.username)}.`,
    );
  } catch (error) {
    console.error(`${config.label} OAuth callback error:`, error);
    req.session.authError = `Unable to complete ${config.label} sign-in right now. Please try again.`;
    return saveAndRedirect(req, res, "/auth/login");
  }
}

export function logout(req, res) {
  const reqMeta = extractRequestMeta(req);
  if (reqMeta.actorId) {
    void recordActivityLog({
      ...reqMeta,
      targetUserId: reqMeta.actorId,
      action: "USER_LOGOUT",
      entityType: "AUTH",
      entityId: reqMeta.actorId,
      summary: `${reqMeta.actorName || "User"} signed out.`,
    });
  }
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.redirect("/");
  });
}
