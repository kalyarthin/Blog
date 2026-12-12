import express from "express";
import { showHomePage } from "../controllers/homeController.js";
import {
  clearAllNotifications,
  deleteNotification,
  deleteProfileDetail,
  deleteProfileView,
  openNotification,
  readAllNotifications,
  respondFollowRequest,
  showAuthorProfile,
  showNotificationsPage,
  showSettingsPage,
  toggleFollow,
  updateAccountEmail,
  updateAccountPassword,
  updateProfile,
  updateProfileDetailPrivacy,
  updateProfilePhoto,
  updateSettings,
} from "../controllers/profileController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", showHomePage);
router.get("/settings", requireAuth, showSettingsPage);
router.post("/settings", requireAuth, updateSettings);
router.post("/settings/email", requireAuth, updateAccountEmail);
router.post("/settings/password", requireAuth, updateAccountPassword);
router.get("/lang", (req, res) => {
  const nextLang = req.query.set === "my" ? "my" : "en";
  req.session.lang = nextLang;
  res.cookie("blog_lang", nextLang, {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    sameSite: "lax",
    path: "/",
  });
  const rawRedirect = typeof req.query.redirect === "string" ? req.query.redirect : "";
  let safeRedirect = "/";
  if (rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")) {
    safeRedirect = rawRedirect;
  } else {
    const referer = req.get("referer");
    if (referer) {
      try {
        const parsed = new URL(referer);
        safeRedirect = parsed.pathname + parsed.search;
      } catch {
        safeRedirect = "/";
      }
    }
  }
  return res.redirect(safeRedirect);
});
router.get("/profile/:id", showAuthorProfile);
router.post("/profile/:id/follow", requireAuth, toggleFollow);
router.post("/profile/views/:viewerId/delete", requireAuth, deleteProfileView);
router.post("/follow/respond", requireAuth, respondFollowRequest);
router.get("/notifications", requireAuth, showNotificationsPage);
router.get("/notifications/:id/open", requireAuth, openNotification);
router.post("/notifications/read-all", requireAuth, readAllNotifications);
router.post("/notifications/delete-all", requireAuth, clearAllNotifications);
router.post("/notifications/:id/delete", requireAuth, deleteNotification);
router.post("/profile/update", requireAuth, updateProfile);
router.post("/profile/photo", requireAuth, updateProfilePhoto);
router.post("/profile/detail/privacy", requireAuth, updateProfileDetailPrivacy);
router.post("/profile/detail/delete", requireAuth, deleteProfileDetail);

export default router;
