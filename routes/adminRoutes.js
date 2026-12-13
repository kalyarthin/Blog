import express from "express";
import rateLimit from "express-rate-limit";
import { requireAdmin } from "../middleware/authMiddleware.js";
import {
  changePostVisibility,
  changeUserRole,
  dismissPostReports,
  dismissReportItem,
  removeComment,
  removePost,
  removeUser,
  showComments,
  showOverview,
  showPosts,
  showReports,
  showUsers,
} from "../controllers/adminController.js";

const router = express.Router();

const adminMutationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many admin actions. Please slow down and try again.",
});

router.use(requireAdmin);

router.get("/", showOverview);
router.get("/users", showUsers);
router.post("/users/:id/role", adminMutationLimiter, changeUserRole);
router.post("/users/:id/delete", adminMutationLimiter, removeUser);

router.get("/posts", showPosts);
router.post("/posts/:id/visibility", adminMutationLimiter, changePostVisibility);
router.post("/posts/:id/delete", adminMutationLimiter, removePost);

router.get("/comments", showComments);
router.post("/comments/:id/delete", adminMutationLimiter, removeComment);

router.get("/reports", showReports);
router.post("/reports/posts/:postId/dismiss", adminMutationLimiter, dismissPostReports);
router.post("/reports/:id/dismiss", adminMutationLimiter, dismissReportItem);

export default router;
