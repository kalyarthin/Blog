import express from "express";
import {
  addComment,
  createPost,
  deleteComment,
  deletePost,
  editComment,
  likePost,
  listPosts,
  reactToComment,
  reportPost,
  repostPost,
  savePost,
  showCreatePost,
  showEditPost,
  showPostDetail,
  showSavedPosts,
  updatePost,
} from "../controllers/postController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", listPosts);
router.get("/saved", requireAuth, showSavedPosts);
router.get("/new", requireAuth, showCreatePost);
router.post("/", requireAuth, createPost);
router.get("/edit/:id", requireAuth, showEditPost);
router.post("/edit/:id", requireAuth, updatePost);
router.post("/delete/:id", requireAuth, deletePost);
router.post("/comments/:commentId/react", requireAuth, reactToComment);
router.post("/comments/:commentId/edit", requireAuth, editComment);
router.post("/comments/:commentId/delete", requireAuth, deleteComment);
router.post("/:id/comments", requireAuth, addComment);
router.post("/:id/like", requireAuth, likePost);
router.post("/:id/save", requireAuth, savePost);
router.post("/:id/repost", requireAuth, repostPost);
router.post("/:id/report", requireAuth, reportPost);
router.get("/:id", showPostDetail);

export default router;
