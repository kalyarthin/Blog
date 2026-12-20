import prisma from "../lib/prisma.js";

export const RELATIONSHIP_OPTIONS = [
  "Single",
  "In a relationship",
  "Engaged",
  "Married",
  "It's complicated",
];

export const VISIBILITY_OPTIONS = ["PUBLIC", "ONLY_ME"];

export const PROFILE_OPTIONAL_FIELDS = [
  "avatarUrl",
  "coverUrl",
  "bio",
  "work",
  "education",
  "location",
  "hometown",
  "relationship",
  "birthday",
  "website",
  "phone",
];

export const PRIVACY_TRACKED_FIELDS = [
  "bio",
  "work",
  "education",
  "location",
  "hometown",
  "relationship",
  "birthday",
  "website",
  "phone",
  "email",
];

export function normalizeDetailPrivacy(rawPrivacy, fallbackVisibility = "PUBLIC") {
  const safeFallback = VISIBILITY_OPTIONS.includes(fallbackVisibility)
    ? fallbackVisibility
    : "PUBLIC";
  const source =
    rawPrivacy && typeof rawPrivacy === "object" && !Array.isArray(rawPrivacy)
      ? rawPrivacy
      : {};

  return Object.fromEntries(
    PRIVACY_TRACKED_FIELDS.map((field) => [
      field,
      VISIBILITY_OPTIONS.includes(source[field]) ? source[field] : safeFallback,
    ]),
  );
}

const USER_PROFILE_SELECT = {
  id: true,
  username: true,
  email: true,
  phone: true,
  avatarUrl: true,
  coverUrl: true,
  bio: true,
  work: true,
  education: true,
  location: true,
  hometown: true,
  relationship: true,
  birthday: true,
  website: true,
  introVisibility: true,
  detailPrivacy: true,
  profileViewsEnabled: true,
  role: true,
  createdAt: true,
};

export function formatTitleCase(value) {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export async function findUserByEmail(email) {
  return prisma.user.findUnique({
    where: { email },
    select: {
      ...USER_PROFILE_SELECT,
      password: true,
    },
  });
}

export async function findUserById(id) {
  return prisma.user.findUnique({
    where: { id },
    select: USER_PROFILE_SELECT,
  });
}

export async function findUserAuthById(id) {
  return prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      username: true,
      email: true,
      password: true,
    },
  });
}

export async function updateUserEmail(id, email) {
  return prisma.user.update({
    where: { id },
    data: { email },
    select: USER_PROFILE_SELECT,
  });
}

export async function updateUserPassword(id, hashedPassword) {
  return prisma.user.update({
    where: { id },
    data: { password: hashedPassword },
    select: { id: true },
  });
}

export async function createUser({ username, email, password, avatarUrl = null }) {
  return prisma.user.create({
    data: {
      username: formatTitleCase(username),
      email,
      password,
      avatarUrl,
    },
    select: USER_PROFILE_SELECT,
  });
}

export async function findOrCreateOAuthUser({
  provider,
  providerAccountId,
  email,
  emailVerified = false,
  name = "",
  avatarUrl = null,
}) {
  const existingOAuth = await prisma.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider,
        providerAccountId,
      },
    },
    include: {
      user: { select: USER_PROFILE_SELECT },
    },
  });

  if (existingOAuth?.user) {
    return { user: existingOAuth.user, isNewUser: false };
  }

  const resolvedEmail =
    email || (provider === "facebook" ? `facebook-${providerAccountId}@oauth.local` : "");

  if (!resolvedEmail) {
    return { error: "EMAIL_REQUIRED" };
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: resolvedEmail },
    select: USER_PROFILE_SELECT,
  });

  if (existingUser) {
    if (!emailVerified) {
      return { error: "EMAIL_NOT_VERIFIED" };
    }

    const linkedUser = await prisma.$transaction(async (tx) => {
      await tx.oAuthAccount.create({
        data: {
          provider,
          providerAccountId,
          email: email || null,
          userId: existingUser.id,
        },
      });

      if (!existingUser.avatarUrl && avatarUrl) {
        return tx.user.update({
          where: { id: existingUser.id },
          data: { avatarUrl },
          select: USER_PROFILE_SELECT,
        });
      }

      return existingUser;
    });

    return { user: linkedUser, isNewUser: false };
  }

  const fallbackName = resolvedEmail.split("@")[0] || "Fashion Writer";
  const displayName = formatTitleCase(name || fallbackName) || "Fashion Writer";

  const createdUser = await prisma.user.create({
    data: {
      username: displayName,
      email: resolvedEmail,
      password: null,
      avatarUrl: avatarUrl || null,
      oauthAccounts: {
        create: {
          provider,
          providerAccountId,
          email: email || null,
        },
      },
    },
    select: USER_PROFILE_SELECT,
  });

  return { user: createdUser, isNewUser: true };
}

export async function updateUserProfile(id, data) {
  const updatePayload = {};
  if (typeof data.username === "string" && data.username.trim()) {
    updatePayload.username = formatTitleCase(data.username);
  }
  if (VISIBILITY_OPTIONS.includes(data.introVisibility)) {
    updatePayload.introVisibility = data.introVisibility;
  }
  if (data.detailPrivacy && typeof data.detailPrivacy === "object") {
    updatePayload.detailPrivacy = data.detailPrivacy;
  }
  for (const field of PROFILE_OPTIONAL_FIELDS) {
    if (field in data) {
      updatePayload[field] = data[field] || null;
    }
  }

  return prisma.user.update({
    where: { id },
    data: updatePayload,
    select: USER_PROFILE_SELECT,
  });
}

export async function clearUserProfileField(id, field) {
  if (field === "all") {
    const emptyData = Object.fromEntries(PROFILE_OPTIONAL_FIELDS.map((f) => [f, null]));
    return prisma.user.update({
      where: { id },
      data: emptyData,
      select: USER_PROFILE_SELECT,
    });
  }

  if (!PROFILE_OPTIONAL_FIELDS.includes(field)) {
    throw new Error(`Invalid profile field: ${field}`);
  }

  return prisma.user.update({
    where: { id },
    data: { [field]: null },
    select: USER_PROFILE_SELECT,
  });
}

export async function updateUserDetailPrivacy(id, field, visibility) {
  if (!PRIVACY_TRACKED_FIELDS.includes(field) || !VISIBILITY_OPTIONS.includes(visibility)) {
    throw new Error("Invalid privacy field or visibility option.");
  }

  const existing = await findUserById(id);
  const nextPrivacy = normalizeDetailPrivacy(
    existing?.detailPrivacy,
    existing?.introVisibility || "PUBLIC",
  );
  nextPrivacy[field] = visibility;

  return prisma.user.update({
    where: { id },
    data: { detailPrivacy: nextPrivacy },
    select: USER_PROFILE_SELECT,
  });
}

export async function updateProfileViewsSetting(id, enabled) {
  return prisma.user.update({
    where: { id },
    data: { profileViewsEnabled: Boolean(enabled) },
    select: USER_PROFILE_SELECT,
  });
}

/**
 * TikTok-style mutual profile view recording:
 * Records a view ONLY when both the profile owner and the viewer have profileViewsEnabled === true.
 */
export async function recordProfileView(profileId, viewerId) {
  if (!profileId || !viewerId || profileId === viewerId) return null;

  const [profileUser, viewerUser] = await Promise.all([
    prisma.user.findUnique({ where: { id: profileId }, select: { profileViewsEnabled: true } }),
    prisma.user.findUnique({ where: { id: viewerId }, select: { profileViewsEnabled: true } }),
  ]);

  if (!profileUser?.profileViewsEnabled || !viewerUser?.profileViewsEnabled) {
    return null;
  }

  const existingView = await prisma.profileView.findUnique({
    where: { profileId_viewerId: { profileId, viewerId } },
  });

  const viewRecord = await prisma.profileView.upsert({
    where: {
      profileId_viewerId: { profileId, viewerId },
    },
    update: {
      viewedAt: new Date(),
    },
    create: {
      profileId,
      viewerId,
    },
  });

  // Refresh/create unread PROFILE_VIEW notification if none exists recently (or update existing one)
  const existingNoti = await prisma.notification.findFirst({
    where: {
      recipientId: profileId,
      actorId: viewerId,
      type: "PROFILE_VIEW",
    },
  });

  if (existingNoti) {
    if (!existingView || Date.now() - existingNoti.createdAt.getTime() > 60 * 1000) {
      await prisma.notification.update({
        where: { id: existingNoti.id },
        data: { isRead: false, createdAt: new Date() },
      });
    }
  } else {
    await prisma.notification.create({
      data: {
        recipientId: profileId,
        actorId: viewerId,
        type: "PROFILE_VIEW",
        linkUrl: `/profile/${viewerId}`,
      },
    });
  }

  return viewRecord;
}

export async function findProfileViewers(profileId, limit = 30) {
  return prisma.profileView.findMany({
    where: {
      profileId,
      viewer: {
        profileViewsEnabled: true,
      },
    },
    orderBy: { viewedAt: "desc" },
    take: limit,
    select: {
      viewedAt: true,
      viewer: {
        select: {
          id: true,
          username: true,
          avatarUrl: true,
        },
      },
    },
  });
}

export async function getFollowSummary(profileId, viewerId = null) {
  const [followersCount, followingCount, outgoingRow, incomingRow] = await Promise.all([
    prisma.follow.count({ where: { followingId: profileId, status: "ACCEPTED" } }),
    prisma.follow.count({ where: { followerId: profileId, status: "ACCEPTED" } }),
    viewerId
      ? prisma.follow.findUnique({
          where: {
            followerId_followingId: {
              followerId: viewerId,
              followingId: profileId,
            },
          },
        })
      : Promise.resolve(null),
    viewerId && viewerId !== profileId
      ? prisma.follow.findUnique({
          where: {
            followerId_followingId: {
              followerId: profileId,
              followingId: viewerId,
            },
          },
        })
      : Promise.resolve(null),
  ]);

  const outgoingStatus = outgoingRow ? outgoingRow.status : null;
  const incomingStatus = incomingRow ? incomingRow.status : null;

  return {
    followersCount,
    followingCount,
    isFollowing: outgoingStatus === "ACCEPTED",
    outgoingStatus,
    incomingStatus,
    isMutual: outgoingStatus === "ACCEPTED" && incomingStatus === "ACCEPTED",
  };
}

export async function toggleFollowUser(followerId, followingId) {
  if (!followerId || !followingId || Number(followerId) === Number(followingId)) {
    return { ok: false, reason: "SELF_FOLLOW", status: null };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.follow.findUnique({
        where: {
          followerId_followingId: { followerId, followingId },
        },
      });

      if (existing) {
        await tx.follow.delete({ where: { id: existing.id } });
        if (existing.status === "PENDING") {
          await tx.notification.deleteMany({
            where: {
              recipientId: followingId,
              actorId: followerId,
              type: "FOLLOW_REQUEST",
            },
          });
        }
        return { ok: true, status: null };
      }

      await tx.follow.create({
        data: { followerId, followingId, status: "PENDING" },
      });

      await tx.notification.create({
        data: {
          recipientId: followingId,
          actorId: followerId,
          type: "FOLLOW_REQUEST",
          linkUrl: `/profile/${followerId}`,
        },
      });

      return { status: "PENDING" };
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "P2025") {
      const current = await prisma.follow.findUnique({
        where: { followerId_followingId: { followerId, followingId } },
      });
      return { status: current?.status || null, selfFollow: followerId === followingId };
    }
    throw error;
  }
}

export async function respondToFollowRequest(recipientId, actorId, action) {
  if (!recipientId || !actorId || !["accept", "decline"].includes(action)) {
    return { ok: false };
  }

  return prisma.$transaction(async (tx) => {
    const pending = await tx.follow.findUnique({
      where: {
        followerId_followingId: { followerId: actorId, followingId: recipientId },
      },
    });

    if (!pending || pending.status !== "PENDING") {
      return { ok: false };
    }

    if (action === "decline") {
      await tx.follow.delete({ where: { id: pending.id } });
      await tx.notification.deleteMany({
        where: {
          recipientId,
          actorId,
          type: "FOLLOW_REQUEST",
        },
      });
      return { ok: true, accepted: false };
    }

    await tx.follow.update({
      where: { id: pending.id },
      data: { status: "ACCEPTED" },
    });

    await tx.notification.updateMany({
      where: {
        recipientId,
        actorId,
        type: "FOLLOW_REQUEST",
        isRead: false,
      },
      data: { isRead: true },
    });

    await tx.notification.create({
      data: {
        recipientId: actorId,
        actorId: recipientId,
        type: "FOLLOW_ACCEPTED",
        linkUrl: `/profile/${recipientId}`,
      },
    });

    return { ok: true, accepted: true };
  });
}

export async function notifyFollowersOfNewPost(authorId, post) {
  if (!authorId || !post || post.visibility !== "PUBLIC") return;

  const followers = await prisma.follow.findMany({
    where: { followingId: authorId, status: "ACCEPTED" },
    select: { followerId: true },
  });

  if (followers.length === 0) return;

  await prisma.notification.createMany({
    data: followers.map((f) => ({
      recipientId: f.followerId,
      actorId: authorId,
      type: "NEW_POST",
      postTitle: post.title,
      linkUrl: `/posts/${post.id}`,
    })),
  });
}

export async function findNavbarNotificationSummary(recipientId) {
  if (!recipientId) {
    return { notifications: [], totalCount: 0, unreadCount: 0 };
  }

  const [recipient, pendingRequests] = await Promise.all([
    prisma.user.findUnique({
      where: { id: recipientId },
      select: { profileViewsEnabled: true },
    }),
    prisma.follow.findMany({
      where: { followingId: recipientId, status: "PENDING" },
      select: { followerId: true },
    }),
  ]);

  const where = {
    recipientId,
    ...(recipient?.profileViewsEnabled ? {} : { NOT: { type: "PROFILE_VIEW" } }),
  };

  const [rows, totalCount, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        type: true,
        postTitle: true,
        linkUrl: true,
        isRead: true,
        createdAt: true,
        actor: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
      },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { ...where, isRead: false } }),
  ]);

  const pendingActorIds = new Set(pendingRequests.map((r) => r.followerId));
  const notifications = rows.map((row) => ({
    ...row,
    canRespondFollow:
      row.type === "FOLLOW_REQUEST" && row.actor && pendingActorIds.has(row.actor.id),
  }));

  return { notifications, totalCount, unreadCount };
}

export async function findUserNotifications(recipientId, limit = 50) {
  if (!recipientId) return [];

  const [recipient, pendingRequests] = await Promise.all([
    prisma.user.findUnique({
      where: { id: recipientId },
      select: { profileViewsEnabled: true },
    }),
    prisma.follow.findMany({
      where: { followingId: recipientId, status: "PENDING" },
      select: { followerId: true },
    }),
  ]);

  const pendingActorIds = new Set(pendingRequests.map((r) => r.followerId));

  const rows = await prisma.notification.findMany({
    where: {
      recipientId,
      ...(recipient?.profileViewsEnabled
        ? {}
        : { NOT: { type: "PROFILE_VIEW" } }),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      type: true,
      postTitle: true,
      linkUrl: true,
      isRead: true,
      createdAt: true,
      actor: {
        select: {
          id: true,
          username: true,
          avatarUrl: true,
          profileViewsEnabled: true,
        },
      },
    },
  });

  return rows
    .filter((item) => item.type !== "PROFILE_VIEW" || item.actor?.profileViewsEnabled)
    .map((item) => ({
      ...item,
      canRespondFollow:
        item.type === "FOLLOW_REQUEST" &&
        Boolean(item.actor && pendingActorIds.has(item.actor.id)),
    }));
}

export async function markNotificationReadAndFindLink(notificationId, recipientId) {
  const noti = await prisma.notification.findFirst({
    where: { id: notificationId, recipientId },
  });
  if (!noti) return null;

  if (!noti.isRead) {
    await prisma.notification.update({
      where: { id: noti.id },
      data: { isRead: true },
    });
  }
  return noti.linkUrl;
}

export async function markAllNotificationsRead(recipientId) {
  if (!recipientId) return;
  await prisma.notification.updateMany({
    where: { recipientId, isRead: false },
    data: { isRead: true },
  });
}

export async function deleteNotificationById(notificationId, recipientId) {
  if (!notificationId || !recipientId) return { count: 0 };
  return prisma.notification.deleteMany({
    where: { id: notificationId, recipientId },
  });
}

export async function deleteAllNotifications(recipientId) {
  if (!recipientId) return { count: 0 };
  return prisma.notification.deleteMany({
    where: { recipientId },
  });
}

export async function deleteProfileViewEntry(profileId, viewerId) {
  if (!profileId || !viewerId) return { count: 0 };
  return prisma.profileView.deleteMany({
    where: { profileId, viewerId },
  });
}

/**
 * Records the timestamp of a user's successful sign-in.
 */
export async function recordUserLogin(userId) {
  const numericId = Number(userId);
  if (!Number.isInteger(numericId) || numericId <= 0) return;

  await prisma.user.update({
    where: { id: numericId },
    data: { lastLoginAt: new Date() },
  });
}
