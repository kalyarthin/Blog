import bcrypt from "bcryptjs";
import { parseImageUrl } from "../lib/validators.js";
import {
  createUser,
  findUserByEmail,
  formatTitleCase,
} from "../models/userModel.js";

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

function setSessionUser(req, user) {
  req.session.userId = user.id;
  req.session.username = formatTitleCase(user.username);
  req.session.email = user.email;
  req.session.avatarUrl = user.avatarUrl || null;
  req.session.role = user.role;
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

    const isMatch = await bcrypt.compare(validation.rawPassword, user.password);
    if (!isMatch) {
      return res.status(401).render("auth/login", {
        title: "Login",
        error: "Gmail and password does not match!",
        formData: { email: validation.cleanEmail },
      });
    }

    const preservedLang = req.session.lang;
    return req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error("Session regenerate error:", regenErr);
      }
      if (preservedLang) req.session.lang = preservedLang;
      setSessionUser(req, user);
      req.session.status = `Signed in as ${formatTitleCase(user.username)}.`;
      return res.redirect("/");
    });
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
    await createUser({
      username: validation.cleanUsername,
      email: validation.cleanEmail,
      password: hashedPassword,
      avatarUrl: validation.cleanAvatarUrl,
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

export function logout(req, res) {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.redirect("/");
  });
}
