import bcrypt from "bcryptjs";
import { ADMIN_BASE_PATH } from "../lib/adminConfig.js";
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  ADMIN_ROLES,
  deleteCommentAsAdmin,
  deletePostAsAdmin,
  deleteUserAsAdmin,
  dismissAllReportsForPost,
  dismissSinglePostReport,
  findAdminComments,
  findAdminPosts,
  findAdminUsers,
  findReportedPostsQueue,
  getAdminOverviewStats,
  getOpenReportsCount,
  normalizeAdminPageSize,
  updatePostVisibilityAsAdmin,
  updateUserRoleAsAdmin,
} from "../models/adminModel.js";
import { FASHION_CATEGORIES, POST_VISIBILITY_OPTIONS } from "../models/postModel.js";
import { findUserByEmail, formatTitleCase } from "../models/userModel.js";

function parsePositiveInt(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function resolveSafeAdminRedirect(rawTarget, fallback = ADMIN_BASE_PATH) {
  if (
    typeof rawTarget === "string" &&
    (rawTarget === ADMIN_BASE_PATH || rawTarget.startsWith(`${ADMIN_BASE_PATH}/`) || rawTarget.startsWith(`${ADMIN_BASE_PATH}?`)) &&
    !rawTarget.startsWith("//") &&
    !/[\r\n\\]/.test(rawTarget)
  ) {
    return rawTarget;
  }
  return fallback;
}

export function showAdminLogin(req, res) {
  if (req.session?.userId && req.session?.role === "ADMIN") {
    return res.redirect(ADMIN_BASE_PATH);
  }
  return res.render("admin/login", {
    title: "Private Admin Sign In",
    email: "",
  });
}

export async function loginAdmin(req, res) {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";

  if (!email || !password) {
    return res.status(400).render("admin/login", {
      title: "Private Admin Sign In",
      error: "Please enter both administrator email and password.",
      email,
    });
  }

  try {
    const user = await findUserByEmail(email);
    if (!user || !user.password) {
      return res.status(401).render("admin/login", {
        title: "Private Admin Sign In",
        error: "Invalid administrator credentials.",
        email,
      });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).render("admin/login", {
        title: "Private Admin Sign In",
        error: "Invalid administrator credentials.",
        email,
      });
    }

    if (user.role !== "ADMIN") {
      return res.status(403).render("admin/login", {
        title: "Private Admin Sign In",
        error: "Access denied: administrator privileges required.",
        email,
      });
    }

    return req.session.regenerate((err) => {
      if (err) {
        console.error("Admin session regenerate error:", err);
        return res.status(500).render("admin/login", {
          title: "Private Admin Sign In",
          error: "Unable to initialize admin session. Please try again.",
          email,
        });
      }
      req.session.userId = user.id;
      req.session.username = formatTitleCase(user.username);
      req.session.email = user.email;
      req.session.avatarUrl = user.avatarUrl || null;
      req.session.role = user.role;
      req.session.status = `Signed in to private console as ${formatTitleCase(user.username)}.`;
      return req.session.save((saveErr) => {
        if (saveErr) {
          console.error("Admin session save error:", saveErr);
        }
        return res.redirect(ADMIN_BASE_PATH);
      });
    });
  } catch (error) {
    console.error("Admin login error:", error);
    return res.status(500).render("admin/login", {
      title: "Private Admin Sign In",
      error: "Unable to sign in right now.",
      email,
    });
  }
}

export function logoutAdmin(req, res) {
  req.session.destroy(() => {
    res.clearCookie("admin_console.sid");
    return res.redirect(`${ADMIN_BASE_PATH}/login`);
  });
}

export async function showOverview(_req, res) {
  try {
    const overview = await getAdminOverviewStats({ days: 14 });
    return res.render("admin/overview", {
      title: "Admin Dashboard · Overview",
      adminSection: "overview",
      openReportsCount: overview.kpis.reportedPostsCount,
      overview,
    });
  } catch (error) {
    console.error("Admin overview error:", error);
    return res.status(500).send("Unable to load admin overview right now.");
  }
}

export async function showUsers(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const sort = ["newest", "oldest", "most_posts", "title_asc", "title_desc"].includes(req.query.sort)
    ? req.query.sort
    : "newest";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 10);

  try {
    const [{ users, pagination }, openReportsCount] = await Promise.all([
      findAdminUsers({ q, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    return res.render("admin/users", {
      title: "Admin Dashboard · Users",
      adminSection: "users",
      openReportsCount,
      users,
      pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      adminFilters: { q, sort, limit: String(limit) },
    });
  } catch (error) {
    console.error("Admin users error:", error);
    return res.status(500).send("Unable to load users right now.");
  }
}

export async function changeUserRole(req, res) {
  const targetUserId = parsePositiveInt(req.params.id);
  const nextRole = typeof req.body.role === "string" ? req.body.role.trim().toUpperCase() : "";
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/users`);

  if (!targetUserId || !ADMIN_ROLES.includes(nextRole)) {
    req.session.authError = "Invalid user or role selection.";
    return req.session.save(() => res.redirect(redirectUrl));
  }

  try {
    const result = await updateUserRoleAsAdmin({
      actorAdminId: req.session.userId,
      targetUserId,
      nextRole,
    });

    if (!result.ok) {
      const errorMessages = {
        SELF_DEMOTE: "You cannot demote your own admin account.",
        LAST_ADMIN: "Cannot demote the last remaining administrator.",
        NOT_FOUND: "User not found.",
        INVALID_ROLE: "Invalid role specified.",
      };
      req.session.authError = errorMessages[result.reason] || "Unable to update user role.";
      const statusCode = result.reason === "NOT_FOUND" ? 404 : 400;
      return res.status(statusCode).redirect(redirectUrl);
    }

    req.session.status = result.unchanged
      ? `${result.user.username} is already ${result.user.role}.`
      : `Updated ${result.user.username}'s role to ${result.user.role}.`;
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin role update error:", error);
    req.session.authError = "Unable to update user role right now.";
    return res.redirect(redirectUrl);
  }
}

export async function removeUser(req, res) {
  const targetUserId = parsePositiveInt(req.params.id);
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/users`);

  if (!targetUserId) {
    req.session.authError = "Invalid user ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await deleteUserAsAdmin({
      actorAdminId: req.session.userId,
      targetUserId,
    });

    if (!result.ok) {
      const errorMessages = {
        SELF_DELETE: "You cannot delete your own active admin account.",
        ADMIN_PROTECTED: "Demote this administrator to USER before deleting their account.",
        NOT_FOUND: "User not found.",
      };
      req.session.authError = errorMessages[result.reason] || "Unable to delete user.";
      const statusCode = result.reason === "NOT_FOUND" ? 404 : 400;
      return res.status(statusCode).redirect(redirectUrl);
    }

    req.session.status = `Deleted user "${result.deletedUser.username}" and their content.`;
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin delete user error:", error);
    req.session.authError = "Unable to delete user right now.";
    return res.redirect(redirectUrl);
  }
}

export async function showPosts(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const category = FASHION_CATEGORIES.includes(req.query.category) ? req.query.category : "";
  const visibility = POST_VISIBILITY_OPTIONS.includes(req.query.visibility)
    ? req.query.visibility
    : "";
  const reportedOnly = req.query.reported === "1";
  const sort = ["newest", "oldest", "most_reported", "most_liked", "title_asc", "title_desc"].includes(req.query.sort)
    ? req.query.sort
    : "newest";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 10);

  try {
    const [{ posts, pagination }, openReportsCount] = await Promise.all([
      findAdminPosts({ q, category, visibility, reportedOnly, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    return res.render("admin/posts", {
      title: "Admin Dashboard · Posts",
      adminSection: "posts",
      openReportsCount,
      posts,
      pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      adminFilters: { q, category, visibility, reported: reportedOnly ? "1" : "", sort, limit: String(limit) },
    });
  } catch (error) {
    console.error("Admin posts error:", error);
    return res.status(500).send("Unable to load posts right now.");
  }
}

export async function changePostVisibility(req, res) {
  const postId = parsePositiveInt(req.params.id);
  const visibility = typeof req.body.visibility === "string" ? req.body.visibility.trim() : "";
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/posts`);

  if (!postId || !POST_VISIBILITY_OPTIONS.includes(visibility)) {
    req.session.authError = "Invalid post or visibility setting.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await updatePostVisibilityAsAdmin(postId, visibility);
    if (!result.ok) {
      req.session.authError = "Post not found.";
      return res.status(404).redirect(redirectUrl);
    }

    const label = result.post.visibility === "ONLY_ME" ? "Only Me (Hidden)" : "Public";
    req.session.status = `Set "${result.post.title}" visibility to ${label}.`;
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin post visibility error:", error);
    req.session.authError = "Unable to update post visibility right now.";
    return res.redirect(redirectUrl);
  }
}

export async function removePost(req, res) {
  const postId = parsePositiveInt(req.params.id);
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/posts`);

  if (!postId) {
    req.session.authError = "Invalid post ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await deletePostAsAdmin(postId);
    if (!result.ok) {
      req.session.authError = "Post not found.";
      return req.session.save(() => res.redirect(redirectUrl));
    }

    req.session.status = `Deleted post "${result.deletedPost.title}".`;
    return req.session.save(() => res.redirect(redirectUrl));
  } catch (error) {
    console.error("Admin delete post error:", error);
    req.session.authError = "Unable to delete post right now.";
    return res.redirect(redirectUrl);
  }
}

export async function showComments(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const sort = ["newest", "oldest", "title_asc", "title_desc"].includes(req.query.sort)
    ? req.query.sort
    : "newest";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 10);

  try {
    const [{ comments, pagination }, openReportsCount] = await Promise.all([
      findAdminComments({ q, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    return res.render("admin/comments", {
      title: "Admin Dashboard · Comments",
      adminSection: "comments",
      openReportsCount,
      comments,
      pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      adminFilters: { q, sort, limit: String(limit) },
    });
  } catch (error) {
    console.error("Admin comments error:", error);
    return res.status(500).send("Unable to load comments right now.");
  }
}

export async function removeComment(req, res) {
  const commentId = parsePositiveInt(req.params.id);
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/comments`);

  if (!commentId) {
    req.session.authError = "Invalid comment ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await deleteCommentAsAdmin(commentId);
    if (!result.ok) {
      req.session.authError = "Comment not found.";
      return res.status(404).redirect(redirectUrl);
    }

    req.session.status = "Deleted comment.";
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin delete comment error:", error);
    req.session.authError = "Unable to delete comment right now.";
    return res.redirect(redirectUrl);
  }
}

export async function showReports(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const sort = ["most_reported", "newest", "oldest", "title_asc", "title_desc"].includes(req.query.sort)
    ? req.query.sort
    : "most_reported";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 10);

  try {
    const [{ reportedPosts, pagination }, openReportsCount] = await Promise.all([
      findReportedPostsQueue({ q, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    return res.render("admin/reports", {
      title: "Admin Dashboard · Reports",
      adminSection: "reports",
      openReportsCount,
      reportedPosts,
      pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      adminFilters: { q, sort, limit: String(limit) },
    });
  } catch (error) {
    console.error("Admin reports error:", error);
    return res.status(500).send("Unable to load reports queue right now.");
  }
}

export async function dismissPostReports(req, res) {
  const postId = parsePositiveInt(req.params.postId);
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/reports`);

  if (!postId) {
    req.session.authError = "Invalid post ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await dismissAllReportsForPost(postId);
    if (!result.ok) {
      req.session.authError = "Reported post not found.";
      return res.status(404).redirect(redirectUrl);
    }

    req.session.status = `Dismissed ${result.count} report(s) for "${result.post.title}".`;
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin dismiss reports error:", error);
    req.session.authError = "Unable to dismiss reports right now.";
    return res.redirect(redirectUrl);
  }
}

export async function dismissReportItem(req, res) {
  const reportId = parsePositiveInt(req.params.id);
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/reports`);

  if (!reportId) {
    req.session.authError = "Invalid report ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await dismissSinglePostReport(reportId);
    if (!result.ok) {
      req.session.authError = "Report not found.";
      return res.status(404).redirect(redirectUrl);
    }

    req.session.status = "Dismissed report entry.";
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin dismiss single report error:", error);
    req.session.authError = "Unable to dismiss report right now.";
    return res.redirect(redirectUrl);
  }
}
