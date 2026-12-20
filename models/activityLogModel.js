import prisma from "../lib/prisma.js";

export const ACTIVITY_ACTION_GROUPS = {
  AUTH: ["USER_REGISTER", "USER_LOGIN", "USER_LOGOUT", "ADMIN_LOGIN", "ADMIN_LOGIN_FAILED", "ADMIN_LOGOUT"],
  CONTENT: ["POST_CREATE", "POST_UPDATE", "POST_DELETE", "POST_REPOST", "POST_REPORT", "COMMENT_CREATE", "COMMENT_DELETE"],
  ADMIN: [
    "ADMIN_USER_ROLE",
    "ADMIN_USER_DELETE",
    "ADMIN_POST_VISIBILITY",
    "ADMIN_POST_DELETE",
    "ADMIN_COMMENT_DELETE",
    "ADMIN_REPORT_DISMISS",
    "ADMIN_CATEGORY_CREATE",
    "ADMIN_CATEGORY_UPDATE",
    "ADMIN_CATEGORY_DELETE",
  ],
};

export const ALL_ACTIVITY_ACTIONS = [
  ...ACTIVITY_ACTION_GROUPS.AUTH,
  ...ACTIVITY_ACTION_GROUPS.CONTENT,
  ...ACTIVITY_ACTION_GROUPS.ADMIN,
];

function sanitizeText(raw, maxLen) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function parseOptionalPositiveInt(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

/**
 * Extracts actor snapshot and request metadata (IP, User-Agent) safely from an Express request.
 */
export function extractRequestMeta(req) {
  if (!req) {
    return { actorId: null, actorEmail: null, actorName: null, ipAddress: null, userAgent: null };
  }

  const forwarded = req.headers?.["x-forwarded-for"];
  const rawIp =
    typeof forwarded === "string" && forwarded.trim()
      ? forwarded.split(",")[0].trim()
      : req.ip || req.socket?.remoteAddress || null;
  const normalizedIp =
    typeof rawIp === "string" ? rawIp.replace(/^::ffff:/, "") : null;

  return {
    actorId: parseOptionalPositiveInt(req.session?.userId),
    actorEmail: sanitizeText(req.session?.email, 160),
    actorName: sanitizeText(req.session?.username, 120),
    ipAddress: sanitizeText(normalizedIp, 64),
    userAgent: sanitizeText(req.get?.("user-agent") || req.headers?.["user-agent"], 256),
  };
}

/**
 * Appends an audit / activity log entry without throwing on failure.
 */
export async function recordActivityLog({
  actorId = null,
  actorEmail = null,
  actorName = null,
  targetUserId = null,
  action,
  entityType,
  entityId = null,
  summary,
  metadata = null,
  ipAddress = null,
  userAgent = null,
}) {
  try {
    const cleanAction = sanitizeText(action, 64);
    const cleanEntityType = sanitizeText(entityType, 40);
    const cleanSummary = sanitizeText(summary, 500);
    if (!cleanAction || !cleanEntityType || !cleanSummary) return null;

    return await prisma.activityLog.create({
      data: {
        actorId: parseOptionalPositiveInt(actorId),
        actorEmail: sanitizeText(actorEmail, 160),
        actorName: sanitizeText(actorName, 120),
        targetUserId: parseOptionalPositiveInt(targetUserId),
        action: cleanAction,
        entityType: cleanEntityType,
        entityId: parseOptionalPositiveInt(entityId),
        summary: cleanSummary,
        metadata: metadata && typeof metadata === "object" ? metadata : undefined,
        ipAddress: sanitizeText(ipAddress, 64),
        userAgent: sanitizeText(userAgent, 256),
      },
    });
  } catch (error) {
    console.error("Failed to record activity log:", error);
    return null;
  }
}

function buildActivityWhere({ q = "", action = "", entityType = "", userId = null } = {}) {
  const andClauses = [];
  const cleanQ = typeof q === "string" ? q.trim() : "";
  const cleanAction = typeof action === "string" ? action.trim().toUpperCase() : "";
  const cleanEntityType = typeof entityType === "string" ? entityType.trim().toUpperCase() : "";
  const numericUserId = parseOptionalPositiveInt(userId);

  if (numericUserId) {
    andClauses.push({
      OR: [{ actorId: numericUserId }, { targetUserId: numericUserId }],
    });
  }

  if (cleanAction) {
    if (ACTIVITY_ACTION_GROUPS[cleanAction]) {
      andClauses.push({ action: { in: ACTIVITY_ACTION_GROUPS[cleanAction] } });
    } else if (ALL_ACTIVITY_ACTIONS.includes(cleanAction)) {
      andClauses.push({ action: cleanAction });
    }
  }

  if (["AUTH", "USER", "POST", "COMMENT", "REPORT", "CATEGORY"].includes(cleanEntityType)) {
    andClauses.push({ entityType: cleanEntityType });
  }

  if (cleanQ) {
    andClauses.push({
      OR: [
        { summary: { contains: cleanQ, mode: "insensitive" } },
        { actorName: { contains: cleanQ, mode: "insensitive" } },
        { actorEmail: { contains: cleanQ, mode: "insensitive" } },
        { action: { contains: cleanQ, mode: "insensitive" } },
        { ipAddress: { contains: cleanQ, mode: "insensitive" } },
      ],
    });
  }

  return andClauses.length > 0 ? { AND: andClauses } : {};
}

const LOG_INCLUDE = {
  actor: {
    select: { id: true, username: true, email: true, role: true, avatarUrl: true },
  },
  targetUser: {
    select: { id: true, username: true, email: true, role: true },
  },
};

/**
 * Lists paginated activity & audit logs for the admin console.
 */
export async function findAdminActivityLogs({
  q = "",
  action = "",
  entityType = "",
  userId = null,
  sort = "newest",
  page = 1,
  pageSize = 20,
} = {}) {
  const where = buildActivityWhere({ q, action, entityType, userId });
  const safePageSize = Math.min(50, Math.max(5, Number(pageSize) || 20));
  const orderBy =
    sort === "oldest"
      ? [{ createdAt: "asc" }, { id: "asc" }]
      : [{ createdAt: "desc" }, { id: "desc" }];

  const totalItems = await prisma.activityLog.count({ where });
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);

  const logs = await prisma.activityLog.findMany({
    where,
    include: LOG_INCLUDE,
    orderBy,
    skip: (currentPage - 1) * safePageSize,
    take: safePageSize,
  });

  return {
    logs,
    pagination: {
      totalItems,
      pageSize: safePageSize,
      currentPage,
      totalPages,
      hasPrev: currentPage > 1,
      hasNext: currentPage < totalPages,
    },
  };
}

/**
 * Fetches a user's profile summary and their chronological activity/audit history.
 */
export async function findUserHistoryForAdmin({
  userId,
  q = "",
  action = "",
  sort = "newest",
  page = 1,
  pageSize = 20,
} = {}) {
  const numericUserId = parseOptionalPositiveInt(userId);
  if (!numericUserId) return null;

  const member = await prisma.user.findUnique({
    where: { id: numericUserId },
    select: {
      id: true,
      username: true,
      email: true,
      avatarUrl: true,
      role: true,
      isSeeded: true,
      lastLoginAt: true,
      createdAt: true,
      oauthAccounts: { select: { provider: true, createdAt: true } },
      _count: {
        select: {
          posts: true,
          comments: true,
          postLikes: true,
          postSaves: true,
          followers: true,
          following: true,
        },
      },
    },
  });

  if (!member) return null;

  const { logs, pagination } = await findAdminActivityLogs({
    q,
    action,
    userId: numericUserId,
    sort,
    page,
    pageSize,
  });

  return { member, logs, pagination };
}
