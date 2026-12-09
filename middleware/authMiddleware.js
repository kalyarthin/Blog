export function redirectIfAuthenticated(req, res, next) {
  if (req.session.userId) {
    return res.redirect("/");
  }
  return next();
}

export function requireAuth(req, res, next) {
  if (!req.session.userId) {
    const wantsJson = (req.get("accept") || "").includes("application/json");
    if (wantsJson) {
      return res.status(401).json({ ok: false, loginRequired: true });
    }
    req.session.authError = "Please log in first to continue.";
    return res.redirect("/auth/login");
  }
  return next();
}
