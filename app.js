import "dotenv/config";
import express from "express";
import helmet from "helmet";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import path from "path";
import { fileURLToPath } from "url";
import { closeDatabasePool, pool } from "./lib/prisma.js";
import { parseTagList } from "./models/postModel.js";
import { getAllCategoryNames } from "./models/categoryModel.js";
import { renderPostContentHtml, renderPostTitleHtml, stripHtmlToText } from "./lib/htmlSanitizer.js";
import { findNavbarNotificationSummary, formatTitleCase } from "./models/userModel.js";
import { csrfProtection } from "./middleware/csrfMiddleware.js";
import {
  createTranslator,
  resolveLang,
  translateCategory,
  translateRelationship,
} from "./lib/i18n.js";
import authRoutes from "./routes/authRoutes.js";
import homeRoutes from "./routes/homeRoutes.js";
import postRoutes from "./routes/postRoutes.js";
import { createAdminApp } from "./adminApp.js";
import { ADMIN_BASE_PATH, ADMIN_HOST, ADMIN_PORT } from "./lib/adminConfig.js";
import { resolvePublicBaseUrl, resolvePublicImageUrl } from "./lib/urlHelper.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();

const isProduction = process.env.NODE_ENV === "production";
const sessionSecret = process.env.SESSION_SECRET || (isProduction ? "" : "dev-mock-session-secret");
if (!sessionSecret) {
  throw new Error("SESSION_SECRET environment variable is required in production.");
}

const PgSessionStore = connectPgSimple(session);

/** middleware */
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
        connectSrc: ["'self'"],
        scriptSrcAttr: ["'unsafe-inline'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "5mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(
  session({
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
      maxAge: 1000 * 60 * 60 * 24,
    },
  }),
);
app.use(csrfProtection);

// Expose session user fields, flash messages, and fashion categories to all views
app.use(async (req, res, next) => {
  res.locals.userId = req.session.userId || null;
  res.locals.username = req.session.username ? formatTitleCase(req.session.username) : null;
  res.locals.formatName = formatTitleCase;
  res.locals.parseTagList = parseTagList;
  res.locals.stripHtml = stripHtmlToText;
  res.locals.renderPostHtml = renderPostContentHtml;
  res.locals.renderTitleHtml = renderPostTitleHtml;
  res.locals.avatarUrl = req.session.avatarUrl || null;
  res.locals.role = req.session.role || null;
  res.locals.status = req.session.status || null;
  res.locals.error = req.session.authError || null;
  delete req.session.status;
  delete req.session.authError;
  res.locals.fashionCategories = await getAllCategoryNames();
  res.locals.currentPath = req.path;
  res.locals.currentUrl = req.originalUrl;
  const publicBaseUrl = resolvePublicBaseUrl(req);
  res.locals.publicBaseUrl = publicBaseUrl;
  res.locals.currentAbsoluteUrl = `${publicBaseUrl}${req.originalUrl || "/"}`;
  res.locals.defaultShareImage = resolvePublicImageUrl("/images/blog-hero-editorial.jpg", publicBaseUrl, "/images/blog-hero-editorial.jpg");
  const activeLang = resolveLang(req);
  res.locals.lang = activeLang;
  res.locals.t = createTranslator(activeLang);
  res.locals.tCat = (cat) => translateCategory(cat, activeLang);
  res.locals.tRel = (rel) => translateRelationship(rel, activeLang);

  const isHtmlGet =
    req.method === "GET" &&
    !(req.get("accept") || "").includes("application/json");

  if (req.session.userId && isHtmlGet) {
    try {
      const summary = await findNavbarNotificationSummary(req.session.userId);
      res.locals.notifications = summary.notifications;
      res.locals.totalNotificationCount = summary.totalCount;
      res.locals.unreadNotificationCount = summary.unreadCount;
    } catch {
      res.locals.notifications = [];
      res.locals.totalNotificationCount = 0;
      res.locals.unreadNotificationCount = 0;
    }
  } else {
    res.locals.notifications = [];
    res.locals.totalNotificationCount = 0;
    res.locals.unreadNotificationCount = 0;
  }

  next();
});

// Routes (MVC: routes -> controllers -> models) — Public Blog Only
app.use("/", homeRoutes);
app.use("/auth", authRoutes);
app.use("/posts", postRoutes);

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "localhost";
const server = app.listen(PORT, () => {
  console.log(`Server is running on http://${HOST}:${PORT}`);
});

const adminApp = createAdminApp();
const adminServer = adminApp.listen(ADMIN_PORT, ADMIN_HOST, () => {
  console.log(`Private Admin Dashboard is running on http://${ADMIN_HOST}:${ADMIN_PORT}${ADMIN_BASE_PATH}`);
});

let shuttingDown = false;
async function gracefulShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => {
    adminServer.close(async () => {
      try {
        await closeDatabasePool();
      } finally {
        process.exit(0);
      }
    });
  });
}

process.on("SIGINT", gracefulShutdown);
process.on("SIGTERM", gracefulShutdown);
