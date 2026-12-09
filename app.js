import "dotenv/config";
import express from "express";
import helmet from "helmet";
import session from "express-session";
import path from "path";
import { fileURLToPath } from "url";
import { closeDatabasePool } from "./lib/prisma.js";
import { FASHION_CATEGORIES, parseTagList } from "./models/postModel.js";
import { findUserNotifications, formatTitleCase } from "./models/userModel.js";
import {
  createTranslator,
  resolveLang,
  translateCategory,
  translateRelationship,
} from "./lib/i18n.js";
import authRoutes from "./routes/authRoutes.js";
import homeRoutes from "./routes/homeRoutes.js";
import postRoutes from "./routes/postRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();

/** middleware */
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "5mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev-mock-session-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24,
    },
  }),
);

// Expose session user fields, flash messages, and fashion categories to all views
app.use(async (req, res, next) => {
  res.locals.userId = req.session.userId || null;
  res.locals.username = req.session.username ? formatTitleCase(req.session.username) : null;
  res.locals.formatName = formatTitleCase;
  res.locals.parseTagList = parseTagList;
  res.locals.avatarUrl = req.session.avatarUrl || null;
  res.locals.role = req.session.role || null;
  res.locals.status = req.session.status || null;
  res.locals.error = req.session.authError || null;
  delete req.session.status;
  delete req.session.authError;
  res.locals.fashionCategories = FASHION_CATEGORIES;
  res.locals.currentPath = req.path;
  res.locals.currentUrl = req.originalUrl;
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
      const allNotifications = await findUserNotifications(req.session.userId, 100);
      res.locals.notifications = allNotifications.slice(0, 5);
      res.locals.totalNotificationCount = allNotifications.length;
      res.locals.unreadNotificationCount = allNotifications.filter((n) => !n.isRead).length;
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

// Routes (MVC: routes -> controllers -> models)
app.use("/", homeRoutes);
app.use("/auth", authRoutes);
app.use("/posts", postRoutes);

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "localhost";
const server = app.listen(PORT, () => {
  console.log(`Server is running on http://${HOST}:${PORT}`);
});

let shuttingDown = false;
async function gracefulShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(async () => {
    try {
      await closeDatabasePool();
    } finally {
      process.exit(0);
    }
  });
}

process.on("SIGINT", gracefulShutdown);
process.on("SIGTERM", gracefulShutdown);
