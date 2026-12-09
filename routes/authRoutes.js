import express from "express";
import {
  login,
  logout,
  register,
  showLoginPage,
  showRegisterPage,
} from "../controllers/authController.js";
import { redirectIfAuthenticated } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/login", redirectIfAuthenticated, showLoginPage);
router.post("/login", redirectIfAuthenticated, login);
router.get("/register", redirectIfAuthenticated, showRegisterPage);
router.post("/register", redirectIfAuthenticated, register);
router.get("/logout", logout);

export default router;
