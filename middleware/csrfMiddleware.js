import crypto from "crypto";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function ensureCsrfToken(req) {
  if (!req.session) return "";
  if (typeof req.session.csrfToken !== "string" || req.session.csrfToken.length < 32) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }
  return req.session.csrfToken;
}

function tokensMatch(expected, provided) {
  if (typeof expected !== "string" || typeof provided !== "string") return false;
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function csrfProtection(req, res, next) {
  const token = ensureCsrfToken(req);
  res.locals.csrfToken = token;

  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const submitted =
    (req.body && typeof req.body._csrf === "string" ? req.body._csrf : "") ||
    req.get("x-csrf-token") ||
    "";

  if (!tokensMatch(token, submitted)) {
    const wantsJson = (req.get("accept") || "").includes("application/json");
    if (wantsJson) {
      return res.status(403).json({ ok: false, error: "Invalid or missing CSRF token." });
    }
    if (req.session) {
      req.session.authError = "Your session form expired. Please try again.";
    }
    const referer = req.get("referer");
    if (referer) {
      try {
        const parsed = new URL(referer);
        return res.status(403).redirect(parsed.pathname + parsed.search);
      } catch {
        // fallback below
      }
    }
    return res.status(403).redirect("/");
  }

  return next();
}
