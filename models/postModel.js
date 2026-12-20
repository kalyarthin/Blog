import prisma from "../lib/prisma.js";

export const FASHION_CATEGORIES = [
  "Luxury",
  "Streetwear",
  "Haute Couture",
  "Minimalist",
  "Vintage",
  "Sustainable",
  "Accessories",
  "Runway",
];

export const POST_VISIBILITY_OPTIONS = ["PUBLIC", "ONLY_ME"];

export function calculateReadTime(content) {
  if (typeof content !== "string" || !content.trim()) return 1;
  const words = content.trim().split(/\s+/).length;
  return Math.max(1, Math.ceil(words / 180));
}

export function normalizeTags(rawTags) {
  if (typeof rawTags !== "string" || !rawTags.trim()) return null;
  const unique = [];
  const seen = new Set();
  for (const part of rawTags.split(",")) {
    const clean = part.trim().replace(/^#+/, "");
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      unique.push(clean);
    }
  }
  return unique.length > 0 ? unique.slice(0, 6).join(", ") : null;
}

export function parseTagList(tagsString) {
  if (typeof tagsString !== "string" || !tagsString.trim()) return [];
  return tagsString
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

const AUTHOR_SELECT = {
  id: true,
  username: true,
  email: true,
  avatarUrl: true,
};

const POST_INCLUDE = {
  author: { select: AUTHOR_SELECT },
  _count: { select: { likes: true, saves: true, comments: true } },
};

export async function findPosts({ category = "", q = "", viewerId = null } = {}) {
  const cleanCategory = typeof category === "string" ? category.trim() : "";
  const cleanQuery = typeof q === "string" ? q.trim() : "";

  const andClauses = [];

  if (viewerId) {
    andClauses.push({
      OR: [{ visibility: "PUBLIC" }, { authorId: viewerId }],
    });
  } else {
    andClauses.push({ visibility: "PUBLIC" });
  }

  if (cleanCategory && cleanCategory.toLowerCase() !== "all") {
    andClauses.push({
      category: {
        equals: cleanCategory,
        mode: "insensitive",
      },
    });
  }

  if (cleanQuery) {
    andClauses.push({
      OR: [
        { title: { contains: cleanQuery, mode: "insensitive" } },
        { subtitle: { contains: cleanQuery, mode: "insensitive" } },
        { content: { contains: cleanQuery, mode: "insensitive" } },
        { category: { contains: cleanQuery, mode: "insensitive" } },
        { tags: { contains: cleanQuery, mode: "insensitive" } },
        { author: { username: { contains: cleanQuery, mode: "insensitive" } } },
      ],
    });
  }

  return prisma.post.findMany({
    where: { AND: andClauses },
    include: POST_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
}

export async function findCategoryCounts(viewerId = null) {
  const where = viewerId
    ? { OR: [{ visibility: "PUBLIC" }, { authorId: viewerId }] }
    : { visibility: "PUBLIC" };

  const grouped = await prisma.post.groupBy({
    by: ["category"],
    where,
    _count: { id: true },
  });

  const counts = {};
  for (const row of grouped) {
    counts[row.category] = row._count.id;
  }
  return counts;
}

export async function findFeaturedPosts(limit = 3) {
  const picked = [];
  const pickedIds = [];
  const usedCategories = new Set();

  const pickOne = async (whereExtra) => {
    const post = await prisma.post.findFirst({
      where: {
        visibility: "PUBLIC",
        ...(pickedIds.length > 0 ? { id: { notIn: pickedIds } } : {}),
        ...whereExtra,
      },
      include: POST_INCLUDE,
      orderBy: [{ likes: { _count: "desc" } }, { createdAt: "desc" }],
    });
    if (post) {
      picked.push(post);
      pickedIds.push(post.id);
      usedCategories.add(post.category.toLowerCase());
    }
  };

  // 1. Feature post #246 first if public, otherwise top Technology post
  await pickOne({ id: 246 });
  if (picked.length === 0) {
    await pickOne({ category: { equals: "Technology", mode: "insensitive" } });
  }

  // 2. Feature a Luxury post (excluding already-picked IDs)
  if (picked.length < limit) {
    await pickOne({ category: { equals: "Luxury", mode: "insensitive" } });
  }

  // 3. Feature a post from a third distinct category (preferring newer non-default categories first)
  if (picked.length < limit) {
    await pickOne({
      category: {
        notIn: [...FASHION_CATEGORIES, "Technology"],
      },
    });
  }

  // Fill any remaining slots with distinct categories first, then top public posts
  while (picked.length < limit) {
    const beforeCount = picked.length;
    const excludedCats = [...usedCategories];
    if (excludedCats.length > 0) {
      await pickOne({
        NOT: excludedCats.map((c) => ({ category: { equals: c, mode: "insensitive" } })),
      });
    }
    if (picked.length === beforeCount) {
      await pickOne({});
      if (picked.length === beforeCount) break;
    }
  }

  return picked;
}

export async function findRecentPosts(limit = 4) {
  return prisma.post.findMany({
    where: { visibility: "PUBLIC" },
    take: limit,
    include: POST_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

/**
 * Real-time trending posts scored by engagement (likes, comments, saves) with time decay,
 * rotated round-robin across categories so every active category is fairly represented.
 */
export async function findTrendingPosts(limit = 6) {
  const candidates = await prisma.post.findMany({
    where: { visibility: "PUBLIC" },
    include: POST_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 60,
  });

  if (candidates.length === 0) return [];

  const nowMs = Date.now();
  const scored = candidates.map((post) => {
    const likesCount = post._count?.likes ?? 0;
    const commentsCount = post._count?.comments ?? 0;
    const savesCount = post._count?.saves ?? 0;
    const engagement = likesCount * 3 + commentsCount * 4 + savesCount * 5;
    const ageHours = Math.max(0, (nowMs - new Date(post.createdAt).getTime()) / 3_600_000);
    const trendingScore = (engagement + 1) / Math.pow(ageHours + 2, 1.2);

    return {
      ...post,
      likesCount,
      commentsCount,
      savesCount,
      engagementCount: likesCount + commentsCount + savesCount,
      trendingScore,
    };
  });

  // Group posts by category, each sorted by trendingScore descending
  const byCategory = new Map();
  for (const post of scored) {
    const cat = post.category || "Minimalist";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(post);
  }
  for (const list of byCategory.values()) {
    list.sort((a, b) => b.trendingScore - a.trendingScore);
  }

  // Order categories by their top trending post's score descending
  const orderedCategories = [...byCategory.entries()]
    .sort((a, b) => b[1][0].trendingScore - a[1][0].trendingScore)
    .map(([, list]) => list);

  // Round-robin rotation across categories
  const rotated = [];
  let round = 0;
  while (rotated.length < limit) {
    let addedInRound = false;
    for (const catPosts of orderedCategories) {
      if (round < catPosts.length) {
        rotated.push(catPosts[round]);
        addedInRound = true;
        if (rotated.length >= limit) break;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return rotated;
}

export async function findPostById(id) {
  return prisma.post.findUnique({
    where: { id },
    include: POST_INCLUDE,
  });
}

export async function findPostsByAuthor(authorId, includePrivate = false) {
  const where = includePrivate
    ? { authorId }
    : { authorId, visibility: "PUBLIC" };

  return prisma.post.findMany({
    where,
    include: POST_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
}

export async function createPostRecord({
  title,
  subtitle = null,
  content,
  category,
  tags = null,
  readTime,
  imageUrl = null,
  visibility = "PUBLIC",
  authorId,
}) {
  const parsedMinutes = Number(readTime);
  const finalReadTime =
    Number.isInteger(parsedMinutes) && parsedMinutes >= 1
      ? parsedMinutes
      : calculateReadTime(content);

  const safeVisibility = POST_VISIBILITY_OPTIONS.includes(visibility) ? visibility : "PUBLIC";

  return prisma.post.create({
    data: {
      title,
      subtitle: subtitle || null,
      content,
      category,
      tags: normalizeTags(tags),
      readTime: finalReadTime,
      imageUrl: imageUrl || null,
      visibility: safeVisibility,
      authorId,
    },
    include: {
      author: {
        select: {
          id: true,
          username: true,
        },
      },
    },
  });
}

export async function findAuthorProfileById(authorId) {
  return prisma.user.findUnique({
    where: { id: authorId },
    select: {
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
      createdAt: true,
      _count: {
        select: { posts: true },
      },
    },
  });
}

export async function updatePostById(
  id,
  { title, subtitle, content, category, tags, readTime, imageUrl, visibility = "PUBLIC" },
) {
  const parsedMinutes = Number(readTime);
  const finalReadTime =
    Number.isInteger(parsedMinutes) && parsedMinutes >= 1
      ? parsedMinutes
      : calculateReadTime(content);

  const safeVisibility = POST_VISIBILITY_OPTIONS.includes(visibility) ? visibility : "PUBLIC";

  return prisma.post.update({
    where: { id },
    data: {
      title,
      subtitle: subtitle || null,
      content,
      category,
      tags: normalizeTags(tags),
      readTime: finalReadTime,
      imageUrl: imageUrl || null,
      visibility: safeVisibility,
    },
  });
}

export async function deletePostById(id) {
  return prisma.post.delete({
    where: { id },
  });
}

export async function attachPostInteractionState(posts, viewerId = null) {
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const postIds = [...new Set(posts.map((p) => p.id).filter(Boolean))];
  const authorIds = [
    ...new Set(posts.map((p) => p.author?.id ?? p.authorId).filter(Boolean)),
  ];

  let likedSet = new Set();
  let savedSet = new Set();
  let followMap = new Map();

  if (viewerId) {
    const [likes, saves, follows] = await Promise.all([
      prisma.postLike.findMany({
        where: { userId: viewerId, postId: { in: postIds } },
        select: { postId: true },
      }),
      prisma.postSave.findMany({
        where: { userId: viewerId, postId: { in: postIds } },
        select: { postId: true },
      }),
      prisma.follow.findMany({
        where: { followerId: viewerId, followingId: { in: authorIds } },
        select: { followingId: true, status: true },
      }),
    ]);
    likedSet = new Set(likes.map((l) => l.postId));
    savedSet = new Set(saves.map((s) => s.postId));
    followMap = new Map(follows.map((f) => [f.followingId, f.status]));
  }

  return posts.map((post) => {
    const authorId = post.author?.id ?? post.authorId;
    return {
      ...post,
      likesCount: post._count?.likes ?? 0,
      savesCount: post._count?.saves ?? 0,
      commentsCount: post._count?.comments ?? 0,
      isLiked: Boolean(viewerId && likedSet.has(post.id)),
      isSaved: Boolean(viewerId && savedSet.has(post.id)),
      authorFollowStatus: viewerId ? followMap.get(authorId) || null : null,
    };
  });
}

export async function togglePostLike(postId, userId) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post || (post.visibility === "ONLY_ME" && post.authorId !== userId)) {
    return null;
  }

  const postLink = `/posts/${post.id}`;
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.postLike.findUnique({
        where: { postId_userId: { postId, userId } },
      });

      let liked = false;
      if (existing) {
        await tx.postLike.delete({ where: { id: existing.id } });
        if (post.authorId !== userId) {
          await tx.notification.deleteMany({
            where: {
              recipientId: post.authorId,
              actorId: userId,
              type: "POST_LIKE",
              linkUrl: postLink,
            },
          });
        }
      } else {
        await tx.postLike.create({ data: { postId, userId } });
        liked = true;
        if (post.authorId !== userId) {
          const existingNoti = await tx.notification.findFirst({
            where: {
              recipientId: post.authorId,
              actorId: userId,
              type: "POST_LIKE",
              linkUrl: postLink,
            },
            select: { id: true },
          });
          if (!existingNoti) {
            await tx.notification.create({
              data: {
                recipientId: post.authorId,
                actorId: userId,
                type: "POST_LIKE",
                postTitle: post.title,
                linkUrl: postLink,
              },
            });
          }
        }
      }

      const likesCount = await tx.postLike.count({ where: { postId } });
      return { liked, likesCount };
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "P2025") {
      const [currentLike, likesCount] = await Promise.all([
        prisma.postLike.findUnique({ where: { postId_userId: { postId, userId } } }),
        prisma.postLike.count({ where: { postId } }),
      ]);
      return { liked: Boolean(currentLike), likesCount };
    }
    throw error;
  }
}

export async function togglePostSave(postId, userId) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post || (post.visibility === "ONLY_ME" && post.authorId !== userId)) {
    return null;
  }

  const postLink = `/posts/${post.id}`;
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.postSave.findUnique({
        where: { postId_userId: { postId, userId } },
      });

      let saved = false;
      if (existing) {
        await tx.postSave.delete({ where: { id: existing.id } });
        if (post.authorId !== userId) {
          await tx.notification.deleteMany({
            where: {
              recipientId: post.authorId,
              actorId: userId,
              type: "POST_SAVE",
              linkUrl: postLink,
            },
          });
        }
      } else {
        await tx.postSave.create({ data: { postId, userId } });
        saved = true;
        if (post.authorId !== userId) {
          const existingNoti = await tx.notification.findFirst({
            where: {
              recipientId: post.authorId,
              actorId: userId,
              type: "POST_SAVE",
              linkUrl: postLink,
            },
            select: { id: true },
          });
          if (!existingNoti) {
            await tx.notification.create({
              data: {
                recipientId: post.authorId,
                actorId: userId,
                type: "POST_SAVE",
                postTitle: post.title,
                linkUrl: postLink,
              },
            });
          }
        }
      }

      const savesCount = await tx.postSave.count({ where: { postId } });
      return { saved, savesCount };
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "P2025") {
      const [currentSave, savesCount] = await Promise.all([
        prisma.postSave.findUnique({ where: { postId_userId: { postId, userId } } }),
        prisma.postSave.count({ where: { postId } }),
      ]);
      return { saved: Boolean(currentSave), savesCount };
    }
    throw error;
  }
}

export async function findSavedPostsByUser(userId) {
  const rows = await prisma.postSave.findMany({
    where: {
      userId,
      post: {
        OR: [{ visibility: "PUBLIC" }, { authorId: userId }],
      },
    },
    include: {
      post: {
        include: POST_INCLUDE,
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map((row) => ({
    ...row.post,
    savedAt: row.createdAt,
  }));
}

const REPOST_CATEGORY_FALLBACKS = {
  Luxury: "/images/featured-luxury.jpg",
  "Haute Couture": "/images/featured-luxury.jpg",
  Accessories: "/images/featured-luxury.jpg",
  Streetwear: "/images/featured-streetwear.jpg",
  Runway: "/images/featured-streetwear.jpg",
  Minimalist: "/images/featured-minimalist.jpg",
  Vintage: "/images/featured-minimalist.jpg",
  Sustainable: "/images/featured-minimalist.jpg",
};

function resolveRepostImageUrl(original) {
  if (typeof original.imageUrl === "string" && original.imageUrl.trim()) {
    return original.imageUrl.trim();
  }
  if (typeof original.content === "string") {
    const inlineImgMatch = original.content.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (inlineImgMatch && inlineImgMatch[1]) {
      return inlineImgMatch[1].trim();
    }
  }
  return REPOST_CATEGORY_FALLBACKS[original.category] || "/images/blog-hero-editorial.jpg";
}

export async function repostStoryById(postId, userId) {
  const original = await prisma.post.findUnique({
    where: { id: postId },
    include: { author: { select: AUTHOR_SELECT } },
  });
  if (!original || (original.visibility === "ONLY_ME" && original.authorId !== userId)) {
    return null;
  }

  const authorName = original.author?.username || "Writer";
  const repostSubtitle = original.subtitle
    ? `${original.subtitle} · Reposted from ${authorName}`
    : `Reposted from ${authorName}`;

  const created = await prisma.post.create({
    data: {
      title: original.title,
      subtitle: repostSubtitle,
      content: original.content,
      category: original.category,
      tags: original.tags,
      readTime: original.readTime,
      imageUrl: resolveRepostImageUrl(original),
      visibility: "PUBLIC",
      authorId: userId,
    },
  });

  if (original.authorId !== userId) {
    await prisma.notification.create({
      data: {
        recipientId: original.authorId,
        actorId: userId,
        type: "REPOST",
        postTitle: original.title,
        linkUrl: `/posts/${created.id}`,
      },
    });
  }

  return Object.assign(created, {
    originalAuthorId: original.authorId,
    originalAuthorName: authorName,
  });
}

export async function reportPostById(postId, reporterId) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post) return null;

  return prisma.postReport.upsert({
    where: { postId_reporterId: { postId, reporterId } },
    update: { createdAt: new Date() },
    create: { postId, reporterId },
  });
}

export async function findCommentsForPost(postId, viewerId = null) {
  const rows = await prisma.comment.findMany({
    where: { postId },
    orderBy: { createdAt: "asc" },
    include: {
      author: { select: AUTHOR_SELECT },
      _count: { select: { reactions: true } },
    },
  });

  let reactedSet = new Set();
  if (viewerId && rows.length > 0) {
    const reactions = await prisma.commentReaction.findMany({
      where: {
        userId: viewerId,
        commentId: { in: rows.map((r) => r.id) },
      },
      select: { commentId: true },
    });
    reactedSet = new Set(reactions.map((r) => r.commentId));
  }

  const mapped = rows.map((row) => ({
    ...row,
    reactionsCount: row._count?.reactions ?? 0,
    isReacted: Boolean(viewerId && reactedSet.has(row.id)),
    replies: [],
  }));

  const byId = new Map(mapped.map((c) => [c.id, c]));
  const roots = [];
  for (const item of mapped) {
    if (item.parentId && byId.has(item.parentId)) {
      byId.get(item.parentId).replies.push(item);
    } else {
      roots.push(item);
    }
  }

  return roots;
}

export async function findAllMentionUsers(query = "") {
  const clean = typeof query === "string" ? query.trim() : "";
  return prisma.user.findMany({
    where: clean
      ? { username: { contains: clean, mode: "insensitive" } }
      : undefined,
    orderBy: { username: "asc" },
    take: clean ? 8 : 200,
    select: {
      id: true,
      username: true,
      avatarUrl: true,
    },
  });
}

export function extractMentionedUsersFromText(content, users) {
  if (typeof content !== "string" || !content.includes("@") || !Array.isArray(users) || users.length === 0) {
    return [];
  }
  const sorted = [...users].sort((a, b) => (b.username?.length || 0) - (a.username?.length || 0));
  const found = [];
  const seenIds = new Set();

  for (const user of sorted) {
    if (!user?.username || seenIds.has(user.id)) continue;
    const escaped = user.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Match @Username at start or after whitespace/punctuation, followed by whitespace, punctuation, or end
    const regex = new RegExp(`(^|[\\s(])@${escaped}(?=$|[\\s,.;:!?()\\[\\]])`, "i");
    if (regex.test(content)) {
      seenIds.add(user.id);
      found.push(user);
    }
  }
  return found;
}

export async function createCommentRecord({
  postId,
  authorId,
  content,
  parentId = null,
  replyToUsername = null,
}) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post || (post.visibility === "ONLY_ME" && post.authorId !== authorId)) {
    return null;
  }

  let targetParent = null;
  let rootParentId = null;
  if (parentId) {
    targetParent = await prisma.comment.findUnique({
      where: { id: parentId },
      include: { author: { select: AUTHOR_SELECT } },
    });
    if (!targetParent || targetParent.postId !== postId) {
      return null;
    }
    rootParentId = targetParent.parentId || targetParent.id;
  }

  const cleanReplyTo =
    typeof replyToUsername === "string" && replyToUsername.trim()
      ? replyToUsername.trim()
      : targetParent?.author?.username || null;

  const created = await prisma.comment.create({
    data: {
      postId,
      authorId,
      content,
      parentId: rootParentId,
      replyToUsername: rootParentId ? cleanReplyTo : null,
    },
    include: {
      author: { select: AUTHOR_SELECT },
    },
  });

  const commentLink = `/posts/${postId}#comment-${created.id}`;

  // Detect all @mentioned users in this comment/reply and notify each of them
  const allUsers = await findAllMentionUsers();
  const mentionedUsers = extractMentionedUsersFromText(content, allUsers).filter(
    (u) => u.id !== authorId,
  );
  const mentionedIdSet = new Set(mentionedUsers.map((u) => u.id));

  const notificationsToCreate = mentionedUsers.map((u) => ({
    recipientId: u.id,
    actorId: authorId,
    type: "COMMENT_MENTION",
    postTitle: post.title,
    linkUrl: commentLink,
  }));

  if (targetParent && targetParent.authorId !== authorId && !mentionedIdSet.has(targetParent.authorId)) {
    notificationsToCreate.push({
      recipientId: targetParent.authorId,
      actorId: authorId,
      type: "COMMENT_REPLY",
      postTitle: post.title,
      linkUrl: commentLink,
    });
  } else if (!targetParent && post.authorId !== authorId && !mentionedIdSet.has(post.authorId)) {
    notificationsToCreate.push({
      recipientId: post.authorId,
      actorId: authorId,
      type: "POST_COMMENT",
      postTitle: post.title,
      linkUrl: commentLink,
    });
  }

  if (notificationsToCreate.length > 0) {
    await prisma.notification.createMany({ data: notificationsToCreate });
  }

  return {
    ...created,
    reactionsCount: 0,
    isReacted: false,
    replies: [],
  };
}

export async function toggleCommentReaction(commentId, userId) {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    include: { post: { select: { id: true, title: true, authorId: true, visibility: true } } },
  });
  if (
    !comment ||
    (comment.post.visibility === "ONLY_ME" && comment.post.authorId !== userId)
  ) {
    return null;
  }

  const commentLink = `/posts/${comment.postId}#comment-${comment.id}`;
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.commentReaction.findUnique({
        where: { commentId_userId: { commentId, userId } },
      });

      let reacted = false;
      if (existing) {
        await tx.commentReaction.delete({ where: { id: existing.id } });
        if (comment.authorId !== userId) {
          await tx.notification.deleteMany({
            where: {
              recipientId: comment.authorId,
              actorId: userId,
              type: "COMMENT_REACT",
              linkUrl: commentLink,
            },
          });
        }
      } else {
        await tx.commentReaction.create({ data: { commentId, userId } });
        reacted = true;
        if (comment.authorId !== userId) {
          const existingNoti = await tx.notification.findFirst({
            where: {
              recipientId: comment.authorId,
              actorId: userId,
              type: "COMMENT_REACT",
              linkUrl: commentLink,
            },
            select: { id: true },
          });
          if (!existingNoti) {
            await tx.notification.create({
              data: {
                recipientId: comment.authorId,
                actorId: userId,
                type: "COMMENT_REACT",
                postTitle: comment.post.title,
                linkUrl: commentLink,
              },
            });
          }
        }
      }

      const reactionsCount = await tx.commentReaction.count({ where: { commentId } });
      return { reacted, reactionsCount, postId: comment.postId };
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "P2025") {
      const [currentReact, reactionsCount] = await Promise.all([
        prisma.commentReaction.findUnique({ where: { commentId_userId: { commentId, userId } } }),
        prisma.commentReaction.count({ where: { commentId } }),
      ]);
      return { reacted: Boolean(currentReact), reactionsCount, postId: comment.postId };
    }
    throw error;
  }
}

export async function updateCommentById(commentId, userId, content) {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    include: { post: { select: { id: true, title: true } } },
  });
  if (!comment) return null;
  if (comment.authorId !== userId) {
    return { forbidden: true, postId: comment.postId };
  }
  const updated = await prisma.comment.update({
    where: { id: commentId },
    data: { content },
    select: { id: true, postId: true, content: true },
  });

  // Notify any newly @mentioned users added during edit
  const allUsers = await findAllMentionUsers();
  const prevIds = new Set(extractMentionedUsersFromText(comment.content, allUsers).map((u) => u.id));
  const newlyMentioned = extractMentionedUsersFromText(content, allUsers).filter(
    (u) => u.id !== userId && !prevIds.has(u.id),
  );
  if (newlyMentioned.length > 0) {
    const commentLink = `/posts/${comment.postId}#comment-${comment.id}`;
    await prisma.notification.createMany({
      data: newlyMentioned.map((u) => ({
        recipientId: u.id,
        actorId: userId,
        type: "COMMENT_MENTION",
        postTitle: comment.post.title,
        linkUrl: commentLink,
      })),
    });
  }

  return { updated: true, postId: updated.postId, comment: updated };
}

export async function deleteCommentById(commentId, userId) {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { id: true, postId: true, authorId: true },
  });
  if (!comment) return null;
  if (comment.authorId !== userId) {
    return { forbidden: true, postId: comment.postId };
  }
  await prisma.comment.delete({ where: { id: commentId } });
  return { deleted: true, postId: comment.postId };
}
