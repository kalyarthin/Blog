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
import { POST_VISIBILITY_OPTIONS } from "../models/postModel.js";
import {
  createCategoryAsAdmin,
  deleteCategoryAsAdmin,
  findAdminCategories,
  getAllCategoryNames,
  updateCategoryAsAdmin,
} from "../models/categoryModel.js";
import { findUserByEmail, formatTitleCase } from "../models/userModel.js";
import {
  ACTIVITY_ACTION_GROUPS,
  ALL_ACTIVITY_ACTIONS,
  extractRequestMeta,
  findAdminActivityLogs,
  findUserHistoryForAdmin,
  recordActivityLog,
} from "../models/activityLogModel.js";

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
      void recordActivityLog({
        ...extractRequestMeta(req),
        actorId: user.id,
        actorEmail: user.email,
        actorName: formatTitleCase(user.username),
        targetUserId: user.id,
        action: "ADMIN_LOGIN_FAILED",
        entityType: "AUTH",
        entityId: user.id,
        summary: `Failed admin sign-in attempt (invalid password) for ${user.email}.`,
      });
      return res.status(401).render("admin/login", {
        title: "Private Admin Sign In",
        error: "Invalid administrator credentials.",
        email,
      });
    }

    if (user.role !== "ADMIN") {
      void recordActivityLog({
        ...extractRequestMeta(req),
        actorId: user.id,
        actorEmail: user.email,
        actorName: formatTitleCase(user.username),
        targetUserId: user.id,
        action: "ADMIN_LOGIN_FAILED",
        entityType: "AUTH",
        entityId: user.id,
        summary: `Rejected non-admin sign-in attempt to Ops Console by ${user.email}.`,
      });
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
      void recordActivityLog({
        ...extractRequestMeta(req),
        actorId: user.id,
        actorEmail: user.email,
        actorName: formatTitleCase(user.username),
        targetUserId: user.id,
        action: "ADMIN_LOGIN",
        entityType: "AUTH",
        entityId: user.id,
        summary: `${formatTitleCase(user.username)} signed in to Ops Console.`,
      });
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
  const reqMeta = extractRequestMeta(req);
  if (reqMeta.actorId) {
    void recordActivityLog({
      ...reqMeta,
      targetUserId: reqMeta.actorId,
      action: "ADMIN_LOGOUT",
      entityType: "AUTH",
      entityId: reqMeta.actorId,
      summary: `${reqMeta.actorName || "Admin"} signed out of Ops Console.`,
    });
  }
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
    if (!result.unchanged) {
      void recordActivityLog({
        ...extractRequestMeta(req),
        targetUserId,
        action: "ADMIN_USER_ROLE",
        entityType: "USER",
        entityId: targetUserId,
        summary: `Changed ${result.user.username}'s role to ${result.user.role}.`,
        metadata: { role: result.user.role },
      });
    }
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
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_USER_DELETE",
      entityType: "USER",
      entityId: targetUserId,
      summary: `Deleted user "${result.deletedUser.username}" (${result.deletedUser.email}).`,
      metadata: {
        deletedUserId: targetUserId,
        username: result.deletedUser.username,
        email: result.deletedUser.email,
      },
    });
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin delete user error:", error);
    req.session.authError = "Unable to delete user right now.";
    return res.redirect(redirectUrl);
  }
}

export async function showPosts(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const categoryNames = await getAllCategoryNames();
  const category = categoryNames.includes(req.query.category) ? req.query.category : "";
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
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_POST_VISIBILITY",
      entityType: "POST",
      entityId: postId,
      summary: `Set story "${result.post.title}" visibility to ${result.post.visibility}.`,
      metadata: { visibility: result.post.visibility },
    });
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
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_POST_DELETE",
      entityType: "POST",
      entityId: postId,
      summary: `Deleted story "${result.deletedPost.title}".`,
    });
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
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_COMMENT_DELETE",
      entityType: "COMMENT",
      entityId: commentId,
      summary: `Deleted comment #${commentId}.`,
    });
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
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_REPORT_DISMISS",
      entityType: "REPORT",
      entityId: postId,
      summary: `Dismissed ${result.count} report(s) for "${result.post.title}".`,
      metadata: { dismissedCount: result.count },
    });
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin dismiss reports error:", error);
    req.session.authError = "Unable to dismiss reports right now.";
    return res.redirect(redirectUrl);
  }
}

export async function showCategories(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const sort = ["newest", "oldest", "most_posts", "title_asc", "title_desc"].includes(req.query.sort)
    ? req.query.sort
    : "newest";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 10);

  try {
    const [{ categories, pagination }, openReportsCount] = await Promise.all([
      findAdminCategories({ q, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    return res.render("admin/categories", {
      title: "Admin Dashboard · Categories",
      adminSection: "categories",
      openReportsCount,
      categories,
      pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      adminFilters: { q, sort, limit: String(limit) },
    });
  } catch (error) {
    console.error("Admin categories error:", error);
    return res.status(500).send("Unable to load categories right now.");
  }
}

export async function createCategory(req, res) {
  const name = typeof req.body.name === "string" ? req.body.name : "";
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/categories`);

  try {
    const result = await createCategoryAsAdmin(name);
    if (!result.ok) {
      req.session.authError = result.message || "Unable to create category.";
      const statusCode = result.reason === "DUPLICATE" ? 409 : 400;
      return res.status(statusCode).redirect(redirectUrl);
    }

    req.session.status = `Created category "${result.category.name}".`;
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_CATEGORY_CREATE",
      entityType: "CATEGORY",
      entityId: result.category.id,
      summary: `Created category "${result.category.name}".`,
      metadata: { slug: result.category.slug },
    });
    return req.session.save(() => res.redirect(redirectUrl));
  } catch (error) {
    console.error("Admin create category error:", error);
    req.session.authError = "Unable to create category right now.";
    return res.redirect(redirectUrl);
  }
}

export async function updateCategory(req, res) {
  const categoryId = parsePositiveInt(req.params.id);
  const name = typeof req.body.name === "string" ? req.body.name : "";
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/categories`);

  if (!categoryId) {
    req.session.authError = "Invalid category ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await updateCategoryAsAdmin(categoryId, name);
    if (!result.ok) {
      req.session.authError = result.message || "Unable to update category.";
      const statusCode =
        result.reason === "NOT_FOUND" ? 404 : result.reason === "DUPLICATE" ? 409 : 400;
      return res.status(statusCode).redirect(redirectUrl);
    }

    const cascadedNote =
      result.updatedPostsCount > 0
        ? ` Updated ${result.updatedPostsCount} story(ies).`
        : "";
    req.session.status = `Renamed category "${result.previousName}" to "${result.category.name}".${cascadedNote}`;
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_CATEGORY_UPDATE",
      entityType: "CATEGORY",
      entityId: result.category.id,
      summary: `Renamed category "${result.previousName}" to "${result.category.name}".${cascadedNote}`,
      metadata: {
        previousName: result.previousName,
        newName: result.category.name,
        updatedPostsCount: result.updatedPostsCount,
      },
    });
    return req.session.save(() => res.redirect(redirectUrl));
  } catch (error) {
    console.error("Admin update category error:", error);
    req.session.authError = "Unable to update category right now.";
    return res.redirect(redirectUrl);
  }
}

export async function removeCategory(req, res) {
  const categoryId = parsePositiveInt(req.params.id);
  const redirectUrl = resolveSafeAdminRedirect(req.body.returnTo, `${ADMIN_BASE_PATH}/categories`);

  if (!categoryId) {
    req.session.authError = "Invalid category ID.";
    return res.status(400).redirect(redirectUrl);
  }

  try {
    const result = await deleteCategoryAsAdmin(categoryId);
    if (!result.ok) {
      req.session.authError = result.message || "Unable to delete category.";
      const statusCode = result.reason === "NOT_FOUND" ? 404 : 400;
      return res.status(statusCode).redirect(redirectUrl);
    }

    req.session.status = `Deleted category "${result.deletedCategory.name}".`;
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_CATEGORY_DELETE",
      entityType: "CATEGORY",
      entityId: categoryId,
      summary: `Deleted category "${result.deletedCategory.name}".`,
    });
    return req.session.save(() => res.redirect(redirectUrl));
  } catch (error) {
    console.error("Admin delete category error:", error);
    req.session.authError = "Unable to delete category right now.";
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
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "ADMIN_REPORT_DISMISS",
      entityType: "REPORT",
      entityId: reportId,
      summary: `Dismissed report entry #${reportId}.`,
    });
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error("Admin dismiss single report error:", error);
    req.session.authError = "Unable to dismiss report right now.";
    return res.redirect(redirectUrl);
  }
}

export async function showLogs(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const rawAction = typeof req.query.action === "string" ? req.query.action.trim().toUpperCase() : "";
  const action =
    ACTIVITY_ACTION_GROUPS[rawAction] || ALL_ACTIVITY_ACTIONS.includes(rawAction) ? rawAction : "";
  const userId = parsePositiveInt(req.query.userId);
  const sort = req.query.sort === "oldest" ? "oldest" : "newest";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 20);

  try {
    const [{ logs, pagination }, openReportsCount] = await Promise.all([
      findAdminActivityLogs({ q, action, userId, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    return res.render("admin/logs", {
      title: "Admin Dashboard · Activity Logs",
      adminSection: "logs",
      openReportsCount,
      logs,
      pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      actionOptions: ALL_ACTIVITY_ACTIONS,
      actionGroups: Object.keys(ACTIVITY_ACTION_GROUPS),
      adminFilters: {
        q,
        action,
        userId: userId ? String(userId) : "",
        sort,
        limit: String(limit),
      },
    });
  } catch (error) {
    console.error("Admin logs error:", error);
    return res.status(500).send("Unable to load activity logs right now.");
  }
}

export async function showUserHistory(req, res) {
  const targetUserId = parsePositiveInt(req.params.id);
  if (!targetUserId) {
    req.session.authError = "Invalid user ID.";
    return res.redirect(`${ADMIN_BASE_PATH}/users`);
  }

  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const rawAction = typeof req.query.action === "string" ? req.query.action.trim().toUpperCase() : "";
  const action =
    ACTIVITY_ACTION_GROUPS[rawAction] || ALL_ACTIVITY_ACTIONS.includes(rawAction) ? rawAction : "";
  const sort = req.query.sort === "oldest" ? "oldest" : "newest";
  const page = parsePositiveInt(req.query.page) || 1;
  const limit = normalizeAdminPageSize(req.query.limit, 20);

  try {
    const [historyData, openReportsCount] = await Promise.all([
      findUserHistoryForAdmin({ userId: targetUserId, q, action, sort, page, pageSize: limit }),
      getOpenReportsCount(),
    ]);

    if (!historyData) {
      req.session.authError = "User not found.";
      return res.redirect(`${ADMIN_BASE_PATH}/users`);
    }

    return res.render("admin/userHistory", {
      title: `Admin Dashboard · ${formatTitleCase(historyData.member.username)} History`,
      adminSection: "users",
      openReportsCount,
      member: historyData.member,
      logs: historyData.logs,
      pagination: historyData.pagination,
      pageSizeOptions: ADMIN_PAGE_SIZE_OPTIONS,
      actionOptions: ALL_ACTIVITY_ACTIONS,
      actionGroups: Object.keys(ACTIVITY_ACTION_GROUPS),
      adminFilters: {
        q,
        action,
        sort,
        limit: String(limit),
      },
    });
  } catch (error) {
    console.error("Admin user history error:", error);
    return res.status(500).send("Unable to load user history right now.");
  }
}
