import express from "express";
import rateLimit from "express-rate-limit";
import {
  handleOAuthCallback,
  login,
  logout,
  register,
  showLoginPage,
  showRegisterPage,
  startOAuthLogin,
} from "../controllers/authController.js";
import { redirectIfAuthenticated } from "../middleware/authMiddleware.js";

const router = express.Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many authentication attempts. Please try again in 15 minutes.",
});

router.get("/login", redirectIfAuthenticated, showLoginPage);
router.post("/login", authRateLimiter, redirectIfAuthenticated, login);
router.get("/register", redirectIfAuthenticated, showRegisterPage);
router.post("/register", authRateLimiter, redirectIfAuthenticated, register);
router.post("/logout", logout);
router.get("/:provider(google|facebook)", authRateLimiter, redirectIfAuthenticated, startOAuthLogin);
router.get("/:provider(google|facebook)/callback", authRateLimiter, redirectIfAuthenticated, handleOAuthCallback);

export default router;
