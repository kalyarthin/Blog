import prisma from "../lib/prisma.js";
import { ADMIN_BASE_PATH } from "../lib/adminConfig.js";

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

export async function requireAdmin(req, res, next) {
  const wantsJson = (req.get("accept") || "").includes("application/json");
  const adminLoginUrl = `${ADMIN_BASE_PATH}/login`;

  if (!req.session?.userId) {
    if (wantsJson) {
      return res.status(401).json({ ok: false, loginRequired: true });
    }
    if (req.session) {
      req.session.authError = "Please sign in with an administrator account.";
    }
    return res.redirect(adminLoginUrl);
  }

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: Number(req.session.userId) },
      select: { id: true, role: true },
    });

    if (!dbUser) {
      return req.session.destroy(() => {
        res.clearCookie("admin_console.sid");
        if (wantsJson) {
          return res.status(401).json({ ok: false, loginRequired: true });
        }
        return res.redirect(adminLoginUrl);
      });
    }

    req.session.role = dbUser.role;
    res.locals.role = dbUser.role;

    if (dbUser.role !== "ADMIN") {
      if (wantsJson) {
        return res.status(403).json({ ok: false, error: "Admin access required." });
      }
      return res.status(403).render("admin/forbidden", {
        title: "Access Denied",
      });
    }

    return next();
  } catch (error) {
    console.error("Admin authorization error:", error);
    if (wantsJson) {
      return res.status(500).json({ ok: false, error: "Unable to verify permissions." });
    }
    return res.status(500).send("Unable to verify permissions.");
  }
}
