import prisma, { pool } from "../lib/prisma.js";
import { POST_VISIBILITY_OPTIONS } from "./postModel.js";
import { getAllCategoryNames } from "./categoryModel.js";

export const ADMIN_ROLES = ["USER", "ADMIN"];
export const ADMIN_PAGE_SIZE_OPTIONS = [5, 10, 20, 50];
const ADMIN_VISIBLE_MEMBER_WHERE = {
  role: "USER",
  OR: [
    { isSeeded: true },
    { lastLoginAt: { not: null } },
    { posts: { some: {} } },
    { comments: { some: {} } },
  ],
};

function normalizePage(rawPage) {
  const num = Number(rawPage);
  return Number.isInteger(num) && num >= 1 ? num : 1;
}

export function normalizeAdminPageSize(limit, fallback = 10) {
  const num = Number(limit);
  return ADMIN_PAGE_SIZE_OPTIONS.includes(num) ? num : fallback;
}

function buildPagination(totalItems, page, pageSize) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  return {
    totalItems,
    pageSize,
    currentPage,
    totalPages,
    hasPrev: currentPage > 1,
    hasNext: currentPage < totalPages,
  };
}

function toIsoDateKey(dateValue) {
  const d = new Date(dateValue);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Purges active PostgreSQL session rows for a user whose role or existence changed.
 */
export async function revokeUserSessions(userId) {
  const numericId = Number(userId);
  if (!Number.isInteger(numericId) || numericId <= 0) return;

  try {
    await pool.query(
      `DELETE FROM "user_sessions" WHERE (sess->>'userId') ~ '^[0-9]+$' AND (sess->>'userId')::int = $1`,
      [numericId],
    );
  } catch (error) {
    // Ignore if user_sessions table does not exist yet
    if (error?.code !== "42P01") {
      console.error("Failed to revoke user sessions:", error);
    }
  }
}

/**
 * Returns the number of distinct posts currently flagged in PostReport.
 */
export async function getOpenReportsCount() {
  return prisma.post.count({
    where: { reports: { some: {} } },
  });
}

/**
 * Aggregates KPI metrics, 14-day activity series, category distribution, and top content for /admin.
 */
export async function getAdminOverviewStats({ days = 14 } = {}) {
  const safeDays = Math.min(30, Math.max(7, Number(days) || 14));
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
  const seriesStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (safeDays - 1)),
  );

  const [
    totalUsers,
    adminCount,
    newUsers7d,
    totalPosts,
    publicPosts,
    onlyMePosts,
    newPosts7d,
    totalComments,
    totalLikes,
    totalSaves,
    totalReports,
    reportedPostsCount,
    categoryGrouped,
    recentPostsForSeries,
    recentCommentsForSeries,
    recentLikesForSeries,
    topPostsRaw,
    recentUsers,
    recentReportedPosts,
  ] = await Promise.all([
    prisma.user.count({ where: ADMIN_VISIBLE_MEMBER_WHERE }),
    prisma.user.count({ where: { role: "ADMIN" } }),
    prisma.user.count({ where: { ...ADMIN_VISIBLE_MEMBER_WHERE, createdAt: { gte: sevenDaysAgo } } }),
    prisma.post.count(),
    prisma.post.count({ where: { visibility: "PUBLIC" } }),
    prisma.post.count({ where: { visibility: "ONLY_ME" } }),
    prisma.post.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
    prisma.comment.count(),
    prisma.postLike.count(),
    prisma.postSave.count(),
    prisma.postReport.count(),
    prisma.post.count({ where: { reports: { some: {} } } }),
    prisma.post.groupBy({ by: ["category"], _count: { id: true } }),
    prisma.post.findMany({
      where: { createdAt: { gte: seriesStart } },
      select: { createdAt: true },
    }),
    prisma.comment.findMany({
      where: { createdAt: { gte: seriesStart } },
      select: { createdAt: true },
    }),
    prisma.postLike.findMany({
      where: { createdAt: { gte: seriesStart } },
      select: { createdAt: true },
    }),
    prisma.post.findMany({
      take: 5,
      include: {
        author: { select: { id: true, username: true, avatarUrl: true } },
        _count: { select: { likes: true, comments: true, saves: true, reports: true } },
      },
      orderBy: [{ likes: { _count: "desc" } }, { comments: { _count: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.user.findMany({
      where: ADMIN_VISIBLE_MEMBER_WHERE,
      take: 5,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        username: true,
        email: true,
        avatarUrl: true,
        role: true,
        createdAt: true,
        _count: { select: { posts: true } },
      },
    }),
    prisma.post.findMany({
      where: { reports: { some: {} } },
      take: 5,
      orderBy: [{ reports: { _count: "desc" } }, { createdAt: "desc" }],
      include: {
        author: { select: { id: true, username: true } },
        _count: { select: { reports: true } },
      },
    }),
  ]);

  // Build continuous daily series for the last `safeDays` days
  const seriesMap = new Map();
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (let i = 0; i < safeDays; i += 1) {
    const d = new Date(seriesStart.getTime() + i * 86_400_000);
    const key = toIsoDateKey(d);
    seriesMap.set(key, {
      isoDate: key,
      label: `${monthNames[d.getUTCMonth()]} ${d.getUTCDate()}`,
      posts: 0,
      comments: 0,
      likes: 0,
      total: 0,
    });
  }

  for (const row of recentPostsForSeries) {
    const bucket = seriesMap.get(toIsoDateKey(row.createdAt));
    if (bucket) {
      bucket.posts += 1;
      bucket.total += 1;
    }
  }
  for (const row of recentCommentsForSeries) {
    const bucket = seriesMap.get(toIsoDateKey(row.createdAt));
    if (bucket) {
      bucket.comments += 1;
      bucket.total += 1;
    }
  }
  for (const row of recentLikesForSeries) {
    const bucket = seriesMap.get(toIsoDateKey(row.createdAt));
    if (bucket) {
      bucket.likes += 1;
      bucket.total += 1;
    }
  }

  const activitySeries = [...seriesMap.values()];
  const maxDailyActivity = Math.max(1, ...activitySeries.map((d) => d.total));

  const categoryNames = await getAllCategoryNames();
  const categoryMap = new Map(categoryGrouped.map((row) => [row.category, row._count.id]));
  const allCategoryKeys = [...new Set([...categoryNames, ...categoryMap.keys()])];
  const categoryBreakdown = allCategoryKeys.map((cat) => {
    const count = categoryMap.get(cat) || 0;
    const sharePercent = totalPosts > 0 ? Math.round((count / totalPosts) * 100) : 0;
    return { category: cat, count, sharePercent };
  }).sort((a, b) => b.count - a.count);

  const topPosts = topPostsRaw.map((post) => ({
    ...post,
    engagementScore:
      (post._count?.likes ?? 0) + (post._count?.comments ?? 0) + (post._count?.saves ?? 0),
  }));

  return {
    kpis: {
      totalUsers,
      adminCount,
      newUsers7d,
      totalPosts,
      publicPosts,
      onlyMePosts,
      newPosts7d,
      totalComments,
      totalLikes,
      totalSaves,
      totalEngagement: totalComments + totalLikes + totalSaves,
      totalReports,
      reportedPostsCount,
    },
    activitySeries,
    maxDailyActivity,
    categoryBreakdown,
    topPosts,
    recentUsers,
    recentReportedPosts,
  };
}

/**
 * Lists non-admin members with search, sorting, and pagination.
 */
export async function findAdminUsers({
  q = "",
  sort = "newest",
  page = 1,
  pageSize = 10,
} = {}) {
  const cleanQuery = typeof q === "string" ? q.trim() : "";
  const safePageSize = normalizeAdminPageSize(pageSize, 10);
  const andClauses = [ADMIN_VISIBLE_MEMBER_WHERE];

  if (cleanQuery) {
    andClauses.push({
      OR: [
        { username: { contains: cleanQuery, mode: "insensitive" } },
        { email: { contains: cleanQuery, mode: "insensitive" } },
      ],
    });
  }

  const where = { AND: andClauses };
  let orderBy = [{ createdAt: "desc" }, { id: "desc" }];
  if (sort === "oldest") {
    orderBy = [{ createdAt: "asc" }, { id: "asc" }];
  } else if (sort === "most_posts") {
    orderBy = [{ posts: { _count: "desc" } }, { createdAt: "desc" }];
  } else if (sort === "title_asc") {
    orderBy = [{ username: "asc" }, { id: "asc" }];
  } else if (sort === "title_desc") {
    orderBy = [{ username: "desc" }, { id: "desc" }];
  }

  const totalItems = await prisma.user.count({ where });
  const pagination = buildPagination(totalItems, normalizePage(page), safePageSize);

  const users = await prisma.user.findMany({
    where,
    orderBy,
    skip: (pagination.currentPage - 1) * pagination.pageSize,
    take: pagination.pageSize,
    select: {
      id: true,
      username: true,
      email: true,
      avatarUrl: true,
      role: true,
      createdAt: true,
      _count: {
        select: {
          posts: true,
          comments: true,
          followers: true,
        },
      },
    },
  });

  return { users, pagination };
}

/**
 * Updates a user's role with self-demotion and last-admin protection.
 */
export async function updateUserRoleAsAdmin({ actorAdminId, targetUserId, nextRole }) {
  if (!ADMIN_ROLES.includes(nextRole)) {
    return { ok: false, reason: "INVALID_ROLE" };
  }
  if (Number(actorAdminId) === Number(targetUserId) && nextRole !== "ADMIN") {
    return { ok: false, reason: "SELF_DEMOTE" };
  }

  const result = await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, username: true, role: true },
    });
    if (!target) {
      return { ok: false, reason: "NOT_FOUND" };
    }
    if (target.role === nextRole) {
      return { ok: true, unchanged: true, user: target };
    }
    if (target.role === "ADMIN" && nextRole !== "ADMIN") {
      const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
      if (adminCount <= 1) {
        return { ok: false, reason: "LAST_ADMIN" };
      }
    }

    const updated = await tx.user.update({
      where: { id: targetUserId },
      data: { role: nextRole },
      select: { id: true, username: true, role: true },
    });
    return { ok: true, user: updated };
  });

  if (result.ok && !result.unchanged) {
    await revokeUserSessions(targetUserId);
  }
  return result;
}

/**
 * Deletes a non-admin user account and purges their active sessions.
 */
export async function deleteUserAsAdmin({ actorAdminId, targetUserId }) {
  if (Number(actorAdminId) === Number(targetUserId)) {
    return { ok: false, reason: "SELF_DELETE" };
  }

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, username: true, role: true },
  });
  if (!target) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (target.role === "ADMIN") {
    return { ok: false, reason: "ADMIN_PROTECTED" };
  }

  await prisma.user.delete({ where: { id: targetUserId } });
  await revokeUserSessions(targetUserId);
  return { ok: true, deletedUser: target };
}

/**
 * Lists all posts (PUBLIC and ONLY_ME) for admin moderation.
 */
export async function findAdminPosts({
  q = "",
  category = "",
  visibility = "",
  reportedOnly = false,
  sort = "newest",
  page = 1,
  pageSize = 10,
} = {}) {
  const cleanQuery = typeof q === "string" ? q.trim() : "";
  const categoryNames = category ? await getAllCategoryNames() : [];
  const cleanCategory = categoryNames.includes(category) ? category : "";
  const cleanVisibility = POST_VISIBILITY_OPTIONS.includes(visibility) ? visibility : "";
  const safePageSize = normalizeAdminPageSize(pageSize, 10);
  const andClauses = [];

  if (cleanQuery) {
    andClauses.push({
      OR: [
        { title: { contains: cleanQuery, mode: "insensitive" } },
        { subtitle: { contains: cleanQuery, mode: "insensitive" } },
        { author: { username: { contains: cleanQuery, mode: "insensitive" } } },
        { author: { email: { contains: cleanQuery, mode: "insensitive" } } },
      ],
    });
  }
  if (cleanCategory) {
    andClauses.push({ category: cleanCategory });
  }
  if (cleanVisibility) {
    andClauses.push({ visibility: cleanVisibility });
  }
  if (reportedOnly) {
    andClauses.push({ reports: { some: {} } });
  }

  const where = andClauses.length > 0 ? { AND: andClauses } : undefined;
  let orderBy = [{ createdAt: "desc" }, { id: "desc" }];
  if (sort === "oldest") {
    orderBy = [{ createdAt: "asc" }, { id: "asc" }];
  } else if (sort === "most_reported") {
    orderBy = [{ reports: { _count: "desc" } }, { createdAt: "desc" }];
  } else if (sort === "most_liked") {
    orderBy = [{ likes: { _count: "desc" } }, { createdAt: "desc" }];
  } else if (sort === "title_asc") {
    orderBy = [{ title: "asc" }, { id: "asc" }];
  } else if (sort === "title_desc") {
    orderBy = [{ title: "desc" }, { id: "desc" }];
  }

  const totalItems = await prisma.post.count({ where });
  const pagination = buildPagination(totalItems, normalizePage(page), safePageSize);

  const posts = await prisma.post.findMany({
    where,
    orderBy,
    skip: (pagination.currentPage - 1) * pagination.pageSize,
    take: pagination.pageSize,
    include: {
      author: { select: { id: true, username: true, email: true, avatarUrl: true } },
      _count: { select: { likes: true, comments: true, saves: true, reports: true } },
    },
  });

  return { posts, pagination };
}

/**
 * Updates a post's visibility (PUBLIC / ONLY_ME) as an administrator.
 */
export async function updatePostVisibilityAsAdmin(postId, visibility) {
  if (!POST_VISIBILITY_OPTIONS.includes(visibility)) {
    return { ok: false, reason: "INVALID_VISIBILITY" };
  }
  const existing = await prisma.post.findUnique({
    where: { id: postId },
    select: { id: true, title: true, visibility: true },
  });
  if (!existing) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  const updated = await prisma.post.update({
    where: { id: postId },
    data: { visibility },
    select: { id: true, title: true, visibility: true },
  });
  return { ok: true, post: updated };
}

/**
 * Permanently deletes any post as an administrator.
 */
export async function deletePostAsAdmin(postId) {
  const existing = await prisma.post.findUnique({
    where: { id: postId },
    select: { id: true, title: true },
  });
  if (!existing) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  await prisma.post.delete({ where: { id: postId } });
  return { ok: true, deletedPost: existing };
}

/**
 * Lists comments and replies across the platform for moderation.
 */
export async function findAdminComments({
  q = "",
  sort = "newest",
  page = 1,
  pageSize = 10,
} = {}) {
  const cleanQuery = typeof q === "string" ? q.trim() : "";
  const safePageSize = normalizeAdminPageSize(pageSize, 10);
  const where = cleanQuery
    ? {
        OR: [
          { content: { contains: cleanQuery, mode: "insensitive" } },
          { author: { username: { contains: cleanQuery, mode: "insensitive" } } },
          { post: { title: { contains: cleanQuery, mode: "insensitive" } } },
        ],
      }
    : undefined;

  let orderBy = [{ createdAt: "desc" }, { id: "desc" }];
  if (sort === "oldest") {
    orderBy = [{ createdAt: "asc" }, { id: "asc" }];
  } else if (sort === "title_asc") {
    orderBy = [{ post: { title: "asc" } }, { createdAt: "desc" }];
  } else if (sort === "title_desc") {
    orderBy = [{ post: { title: "desc" } }, { createdAt: "desc" }];
  }

  const totalItems = await prisma.comment.count({ where });
  const pagination = buildPagination(totalItems, normalizePage(page), safePageSize);

  const comments = await prisma.comment.findMany({
    where,
    orderBy,
    skip: (pagination.currentPage - 1) * pagination.pageSize,
    take: pagination.pageSize,
    include: {
      author: { select: { id: true, username: true, email: true, avatarUrl: true } },
      post: { select: { id: true, title: true, visibility: true } },
      _count: { select: { reactions: true, replies: true } },
    },
  });

  return { comments, pagination };
}

/**
 * Permanently deletes any comment or reply as an administrator.
 */
export async function deleteCommentAsAdmin(commentId) {
  const existing = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { id: true },
  });
  if (!existing) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  await prisma.comment.delete({ where: { id: commentId } });
  return { ok: true };
}

/**
 * Lists posts that have active PostReport records, ordered by report count descending.
 */
export async function findReportedPostsQueue({
  q = "",
  sort = "most_reported",
  page = 1,
  pageSize = 10,
} = {}) {
  const cleanQuery = typeof q === "string" ? q.trim() : "";
  const safePageSize = normalizeAdminPageSize(pageSize, 10);
  const where = {
    reports: { some: {} },
    ...(cleanQuery
      ? {
          OR: [
            { title: { contains: cleanQuery, mode: "insensitive" } },
            { author: { username: { contains: cleanQuery, mode: "insensitive" } } },
            {
              reports: {
                some: {
                  reporter: { username: { contains: cleanQuery, mode: "insensitive" } },
                },
              },
            },
          ],
        }
      : {}),
  };

  let orderBy = [{ reports: { _count: "desc" } }, { createdAt: "desc" }];
  if (sort === "newest") {
    orderBy = [{ createdAt: "desc" }, { id: "desc" }];
  } else if (sort === "oldest") {
    orderBy = [{ createdAt: "asc" }, { id: "asc" }];
  } else if (sort === "title_asc") {
    orderBy = [{ title: "asc" }, { id: "asc" }];
  } else if (sort === "title_desc") {
    orderBy = [{ title: "desc" }, { id: "desc" }];
  }

  const totalItems = await prisma.post.count({ where });
  const pagination = buildPagination(totalItems, normalizePage(page), safePageSize);

  const reportedPosts = await prisma.post.findMany({
    where,
    orderBy,
    skip: (pagination.currentPage - 1) * pagination.pageSize,
    take: pagination.pageSize,
    include: {
      author: { select: { id: true, username: true, email: true, avatarUrl: true } },
      _count: { select: { reports: true, likes: true, comments: true } },
      reports: {
        orderBy: { createdAt: "desc" },
        include: {
          reporter: { select: { id: true, username: true, email: true, avatarUrl: true } },
        },
      },
    },
  });

  return { reportedPosts, pagination };
}

/**
 * Dismisses all reports associated with a specific post.
 */
export async function dismissAllReportsForPost(postId) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    select: { id: true, title: true },
  });
  if (!post) return { ok: false, reason: "NOT_FOUND" };

  const deleted = await prisma.postReport.deleteMany({ where: { postId } });
  return { ok: true, count: deleted.count, post };
}

/**
 * Dismisses a single PostReport entry by its ID.
 */
export async function dismissSinglePostReport(reportId) {
  const existing = await prisma.postReport.findUnique({
    where: { id: reportId },
    select: { id: true },
  });
  if (!existing) return { ok: false, reason: "NOT_FOUND" };

  await prisma.postReport.delete({ where: { id: reportId } });
  return { ok: true };
}
