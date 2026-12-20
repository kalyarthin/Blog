import express from "express";
import helmet from "helmet";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "./lib/prisma.js";
import { ADMIN_BASE_PATH, ADMIN_PORT, PUBLIC_APP_URL } from "./lib/adminConfig.js";
import { getAllCategoryNames } from "./models/categoryModel.js";
import { formatTitleCase } from "./models/userModel.js";
import { csrfProtection } from "./middleware/csrfMiddleware.js";
import {
  createTranslator,
  resolveLang,
  translateCategory,
} from "./lib/i18n.js";
import adminRoutes from "./routes/adminRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createAdminApp() {
  const adminApp = express();
  const isProduction = process.env.NODE_ENV === "production";
  const sessionSecret =
    process.env.ADMIN_SESSION_SECRET ||
    process.env.SESSION_SECRET ||
    (isProduction ? "" : "dev-mock-admin-session-secret");

  if (!sessionSecret) {
    throw new Error("ADMIN_SESSION_SECRET or SESSION_SECRET environment variable is required in production.");
  }

  const PgSessionStore = connectPgSimple(session);

  adminApp.set("view engine", "ejs");
  adminApp.set("views", path.join(__dirname, "views"));

  adminApp.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
          connectSrc: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  adminApp.use((_req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    next();
  });

  adminApp.use(express.urlencoded({ extended: true, limit: "2mb" }));
  adminApp.use(express.static(path.join(__dirname, "public")));

  adminApp.use(
    session({
      name: "admin_console.sid",
      store: new PgSessionStore({
        pool,
        tableName: "user_sessions",
        createTableIfMissing: true,
      }),
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        secure: isProduction,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 1000 * 60 * 60 * 8,
      },
    }),
  );

  adminApp.use(csrfProtection);

  adminApp.use(async (req, res, next) => {
    res.locals.adminBasePath = ADMIN_BASE_PATH;
    res.locals.adminPort = ADMIN_PORT;
    res.locals.publicAppUrl = PUBLIC_APP_URL;
    res.locals.userId = req.session.userId || null;
    res.locals.username = req.session.username ? formatTitleCase(req.session.username) : null;
    res.locals.email = req.session.email || null;
    res.locals.formatName = formatTitleCase;
    res.locals.avatarUrl = req.session.avatarUrl || null;
    res.locals.role = req.session.role || null;
    res.locals.status = req.session.status || null;
    res.locals.error = req.session.authError || null;
    delete req.session.status;
    delete req.session.authError;
    res.locals.fashionCategories = await getAllCategoryNames();
    res.locals.currentPath = req.path;
    res.locals.currentUrl = req.originalUrl;
    const activeLang = resolveLang(req);
    res.locals.lang = activeLang;
    res.locals.t = createTranslator(activeLang);
    res.locals.tCat = (cat) => translateCategory(cat, activeLang);
    next();
  });

  adminApp.use(ADMIN_BASE_PATH, adminRoutes);

  adminApp.use((req, res) => {
    const wantsJson = (req.get("accept") || "").includes("application/json");
    if (wantsJson) {
      return res.status(404).json({ ok: false, error: "Not found." });
    }
    return res.status(404).send("Not Found");
  });

  return adminApp;
}
