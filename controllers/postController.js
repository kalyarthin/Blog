import { resolveImageInput } from "../lib/validators.js";
import { sanitizeInlineTitleHtml, sanitizePostHtml, stripHtmlToText } from "../lib/htmlSanitizer.js";
import {
  attachPostInteractionState,
  createCommentRecord,
  createPostRecord,
  deleteCommentById,
  deletePostById,
  findAllMentionUsers,
  findCategoryCounts,
  findCommentsForPost,
  findPostById,
  findPosts,
  findSavedPostsByUser,
  findTrendingPosts,
  POST_VISIBILITY_OPTIONS,
  reportPostById,
  repostStoryById,
  toggleCommentReaction,
  togglePostLike,
  togglePostSave,
  updateCommentById,
  updatePostById,
} from "../models/postModel.js";
import { notifyFollowersOfNewPost } from "../models/userModel.js";
import { getAllCategoryNames } from "../models/categoryModel.js";
import { extractRequestMeta, recordActivityLog } from "../models/activityLogModel.js";
import { resolvePublicBaseUrl, resolvePublicImageUrl } from "../lib/urlHelper.js";

async function validatePostPayload(body) {
  const rawTitle = typeof body.title === "string" ? body.title.trim() : "";
  const title = sanitizeInlineTitleHtml(rawTitle);
  const plainTitle = stripHtmlToText(title);
  const subtitle = typeof body.subtitle === "string" ? body.subtitle.trim() : "";
  const rawContent = typeof body.content === "string" ? body.content.trim() : "";
  const content = sanitizePostHtml(rawContent);
  const plainContent = stripHtmlToText(content);
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const tags = typeof body.tags === "string" ? body.tags.trim() : "";
  const rawReadTime = typeof body.readTime === "string" ? body.readTime.trim() : "";
  const rawVisibility = typeof body.visibility === "string" ? body.visibility.trim() : "PUBLIC";
  const visibility = POST_VISIBILITY_OPTIONS.includes(rawVisibility) ? rawVisibility : "PUBLIC";
  const urlCheck = await resolveImageInput(body.imageUrl);

  const formData = {
    title,
    subtitle,
    content,
    category,
    tags,
    readTime: rawReadTime,
    imageUrl: urlCheck.value || "",
    visibility,
  };

  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error, formData };
  }

  let parsedReadTime = null;
  if (rawReadTime) {
    const num = Number(rawReadTime);
    if (!Number.isInteger(num) || num < 1 || num > 180) {
      return {
        ok: false,
        error: "Read time must be a whole number of minutes (at least 1).",
        formData,
      };
    }
    parsedReadTime = num;
  }

  const validCategories = await getAllCategoryNames();
  if (!plainTitle || !plainContent || !validCategories.includes(category)) {
    return {
      ok: false,
      error: "Please enter a title, select a category, and write your post content.",
      formData,
    };
  }

  return {
    ok: true,
    formData,
    data: {
      title,
      subtitle: subtitle || null,
      content,
      category,
      tags,
      readTime: parsedReadTime,
      imageUrl: urlCheck.value,
      visibility,
    },
  };
}

export async function listPosts(req, res) {
  const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const viewerId = req.session.userId || null;

  try {
    const [rawPosts, categoryCounts, trendingPosts, fashionCategories] = await Promise.all([
      findPosts({ category, q, viewerId }),
      findCategoryCounts(viewerId),
      findTrendingPosts(6),
      getAllCategoryNames(),
    ]);
    const posts = await attachPostInteractionState(rawPosts, viewerId);
    return res.render("posts/list", {
      title: category ? `${category} Posts` : "Read Posts",
      posts,
      trendingPosts,
      fashionCategories,
      categoryCounts,
      filters: { category, q },
    });
  } catch (error) {
    console.error("Error fetching posts:", error);
    return res.status(500).send("Unable to load posts right now.");
  }
}

export async function showCreatePost(_req, res) {
  const fashionCategories = await getAllCategoryNames();
  return res.render("posts/create", {
    title: "Create Post",
    fashionCategories,
    error: null,
    formData: { visibility: "PUBLIC" },
  });
}

export async function createPost(req, res) {
  const [validated, fashionCategories] = await Promise.all([
    validatePostPayload(req.body),
    getAllCategoryNames(),
  ]);
  if (!validated.ok) {
    return res.status(400).render("posts/create", {
      title: "Create Post",
      fashionCategories,
      error: validated.error,
      formData: validated.formData,
    });
  }

  try {
    const created = await createPostRecord({
      ...validated.data,
      authorId: req.session.userId,
    });
    if (created.visibility === "PUBLIC") {
      await notifyFollowersOfNewPost(req.session.userId, created);
    }
    void recordActivityLog({
      ...extractRequestMeta(req),
      targetUserId: req.session.userId,
      action: "POST_CREATE",
      entityType: "POST",
      entityId: created.id,
      summary: `Published story "${created.title}" in ${created.category}.`,
      metadata: { category: created.category, visibility: created.visibility },
    });
    const visLabel = created.visibility === "ONLY_ME" ? " (Only Me)" : "";
    req.session.status = `Published "${created.title}" in ${created.category}${visLabel}.`;
    if (created.visibility === "ONLY_ME") {
      return res.redirect(`/profile/${req.session.userId}`);
    }
    return res.redirect(`/posts?category=${encodeURIComponent(created.category)}`);
  } catch (error) {
    console.error("Error creating post:", error);
    return res.status(500).render("posts/create", {
      title: "Create Post",
      fashionCategories,
      error: "Unable to publish post right now. Please try again.",
      formData: validated.formData,
    });
  }
}

export async function showEditPost(req, res) {
  const postId = Number(req.params.id);
  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }

  try {
    const post = await findPostById(postId);
    if (!post) {
      return res.status(404).send("Post not found.");
    }

    if (Number(post.authorId) !== Number(req.session.userId)) {
      req.session.authError = "You can only edit your own posts.";
      return res.redirect(`/profile/${post.authorId}`);
    }

    const fashionCategories = await getAllCategoryNames();
    return res.render("posts/edit", {
      title: `Edit · ${post.title}`,
      post,
      fashionCategories,
      error: null,
      formData: {
        title: post.title,
        subtitle: post.subtitle || "",
        category: post.category,
        readTime: post.readTime ? String(post.readTime) : "",
        tags: post.tags || "",
        imageUrl: post.imageUrl || "",
        content: post.content,
        visibility: post.visibility || "PUBLIC",
      },
    });
  } catch (error) {
    console.error("Error loading edit post:", error);
    return res.status(500).send("Unable to load post for editing.");
  }
}

export async function updatePost(req, res) {
  const postId = Number(req.params.id);
  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }

  try {
    const existing = await findPostById(postId);
    if (!existing) {
      return res.status(404).send("Post not found.");
    }

    if (Number(existing.authorId) !== Number(req.session.userId)) {
      req.session.authError = "You can only edit your own posts.";
      return res.redirect(`/profile/${existing.authorId}`);
    }

    const [validated, fashionCategories] = await Promise.all([
      validatePostPayload(req.body),
      getAllCategoryNames(),
    ]);
    if (!validated.ok) {
      return res.status(400).render("posts/edit", {
        title: `Edit · ${existing.title}`,
        post: existing,
        fashionCategories,
        error: validated.error,
        formData: validated.formData,
      });
    }

    const updated = await updatePostById(postId, validated.data);
    void recordActivityLog({
      ...extractRequestMeta(req),
      targetUserId: req.session.userId,
      action: "POST_UPDATE",
      entityType: "POST",
      entityId: updated.id,
      summary: `Updated story "${updated.title}".`,
      metadata: { category: updated.category, visibility: updated.visibility },
    });
    req.session.status = `Updated "${updated.title}".`;
    return res.redirect(`/profile/${req.session.userId}`);
  } catch (error) {
    console.error("Error updating post:", error);
    return res.status(500).send("Unable to update post right now.");
  }
}

export async function deletePost(req, res) {
  const postId = Number(req.params.id);
  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }

  try {
    const existing = await findPostById(postId);
    if (!existing) {
      return res.status(404).send("Post not found.");
    }

    if (existing.authorId !== req.session.userId) {
      req.session.authError = "You can only delete your own posts.";
      return res.redirect(`/profile/${existing.authorId}`);
    }

    await deletePostById(postId);
    void recordActivityLog({
      ...extractRequestMeta(req),
      targetUserId: req.session.userId,
      action: "POST_DELETE",
      entityType: "POST",
      entityId: postId,
      summary: `Deleted story "${existing.title}".`,
    });
    req.session.status = `Successful! Deleted "${existing.title}".`;
    const rawRedirect = typeof req.body.redirectTo === "string" ? req.body.redirectTo : "";
    const safeRedirect =
      rawRedirect.startsWith("/") && !rawRedirect.startsWith("//") && !rawRedirect.startsWith(`/posts/${postId}`)
        ? rawRedirect
        : `/profile/${req.session.userId}`;
    return res.redirect(safeRedirect);
  } catch (error) {
    console.error("Error deleting post:", error);
    return res.status(500).send("Unable to delete post right now.");
  }
}

export async function showPostDetail(req, res) {
  const postId = Number(req.params.id);
  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }

  try {
    const rawPost = await findPostById(postId);
    if (!rawPost) {
      return res.status(404).send("Post not found.");
    }

    if (rawPost.visibility === "ONLY_ME" && rawPost.authorId !== req.session.userId) {
      return res.status(404).send("This post is private.");
    }

    const [[post], comments, mentionUsers] = await Promise.all([
      attachPostInteractionState([rawPost], req.session.userId || null),
      findCommentsForPost(rawPost.id, req.session.userId || null),
      findAllMentionUsers(),
    ]);

    const origin = resolvePublicBaseUrl(req);
    const shareTitle = stripHtmlToText(post.title) || "BLOG Story";
    const rawDesc = stripHtmlToText(post.subtitle || post.content || "");
    const shareDescription = rawDesc.length > 160 ? `${rawDesc.slice(0, 157)}...` : rawDesc;
    const categoryFallbacks = {
      Luxury: "/images/featured-luxury.jpg",
      "Haute Couture": "/images/featured-luxury.jpg",
      Accessories: "/images/featured-luxury.jpg",
      Streetwear: "/images/featured-streetwear.jpg",
      Runway: "/images/featured-streetwear.jpg",
      Minimalist: "/images/featured-minimalist.jpg",
      Vintage: "/images/featured-minimalist.jpg",
      Sustainable: "/images/featured-minimalist.jpg",
    };
    const shareImage = resolvePublicImageUrl(
      post.imageUrl,
      origin,
      categoryFallbacks[post.category] || "/images/featured-luxury.jpg",
    );

    return res.render("posts/show", {
      title: shareTitle,
      post,
      comments,
      mentionUsers,
      shareMeta: {
        type: "article",
        title: shareTitle,
        url: `${origin}/posts/${post.id}`,
        description: shareDescription,
        image: shareImage,
      },
    });
  } catch (error) {
    console.error("Error loading post:", error);
    return res.status(500).send("Unable to load post.");
  }
}

function resolveBackPath(req, fallback = "/posts") {
  const rawRedirect = typeof req.body?.redirectTo === "string" ? req.body.redirectTo : "";
  if (rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")) {
    return rawRedirect;
  }
  const referer = req.get("referer");
  if (referer) {
    try {
      const url = new URL(referer);
      return url.pathname + url.search;
    } catch {
      // Ignore malformed referer
    }
  }
  return fallback;
}

export async function likePost(req, res) {
  const postId = Number(req.params.id);
  const wantsJson = (req.get("accept") || "").includes("application/json");
  if (Number.isNaN(postId)) {
    return wantsJson ? res.status(404).json({ ok: false }) : res.status(404).send("Post not found.");
  }

  try {
    const result = await togglePostLike(postId, req.session.userId);
    if (!result) {
      return wantsJson ? res.status(404).json({ ok: false }) : res.status(404).send("Post not found.");
    }
    if (wantsJson) {
      return res.json({ ok: true, ...result });
    }
    return res.redirect(resolveBackPath(req, `/posts/${postId}`));
  } catch (error) {
    console.error("Error toggling post like:", error);
    return wantsJson
      ? res.status(500).json({ ok: false })
      : res.redirect(resolveBackPath(req, "/posts"));
  }
}

export async function savePost(req, res) {
  const postId = Number(req.params.id);
  const wantsJson = (req.get("accept") || "").includes("application/json");
  if (Number.isNaN(postId)) {
    return wantsJson ? res.status(404).json({ ok: false }) : res.status(404).send("Post not found.");
  }

  try {
    const result = await togglePostSave(postId, req.session.userId);
    if (!result) {
      return wantsJson ? res.status(404).json({ ok: false }) : res.status(404).send("Post not found.");
    }
    if (wantsJson) {
      return res.json({ ok: true, ...result });
    }
    req.session.status = result.saved ? "Saved post." : "Removed from saved posts.";
    return res.redirect(resolveBackPath(req, `/posts/${postId}`));
  } catch (error) {
    console.error("Error toggling post save:", error);
    return wantsJson
      ? res.status(500).json({ ok: false })
      : res.redirect(resolveBackPath(req, "/posts"));
  }
}

export async function showSavedPosts(req, res) {
  const viewerId = req.session.userId;
  try {
    const rawPosts = await findSavedPostsByUser(viewerId);
    const posts = await attachPostInteractionState(rawPosts, viewerId);
    return res.render("posts/saved", {
      title: "Saved Posts",
      posts,
      filters: { category: "", q: "" },
    });
  } catch (error) {
    console.error("Error loading saved posts:", error);
    return res.status(500).send("Unable to load saved posts right now.");
  }
}

export async function repostPost(req, res) {
  const postId = Number(req.params.id);
  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }

  try {
    const reposted = await repostStoryById(postId, req.session.userId);
    if (!reposted) {
      req.session.authError = "Unable to repost this post.";
      return req.session.save(() => res.redirect(resolveBackPath(req, "/posts")));
    }
    const reqMeta = extractRequestMeta(req);
    const actorLabel = reqMeta.actorName || "Member";
    const origAuthorLabel = reposted.originalAuthorName || "Writer";
    const cleanTitle = stripHtmlToText(reposted.title);
    void recordActivityLog({
      ...reqMeta,
      targetUserId: reposted.originalAuthorId || req.session.userId,
      action: "POST_REPOST",
      entityType: "POST",
      entityId: reposted.id,
      summary: `${actorLabel} reposted ${origAuthorLabel}'s post "${cleanTitle}".`,
      metadata: {
        repostedFromId: postId,
        originalAuthorId: reposted.originalAuthorId,
        originalAuthorName: origAuthorLabel,
      },
    });
    req.session.status = `Successful! Reposted "${cleanTitle}" to your profile.`;
    return req.session.save(() =>
      res.redirect(resolveBackPath(req, `/profile/${req.session.userId}`)),
    );
  } catch (error) {
    console.error("Error reposting story:", error);
    req.session.authError = "Unable to repost right now.";
    return req.session.save(() => res.redirect(resolveBackPath(req, "/posts")));
  }
}

export async function reportPost(req, res) {
  const postId = Number(req.params.id);
  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }

  try {
    await reportPostById(postId, req.session.userId);
    void recordActivityLog({
      ...extractRequestMeta(req),
      action: "POST_REPORT",
      entityType: "REPORT",
      entityId: postId,
      summary: `Reported post #${postId}.`,
    });
    req.session.status = "Successful! Post reported. Thank you for helping keep our community safe.";
  } catch (error) {
    console.error("Error reporting post:", error);
    req.session.authError = "Unable to submit report right now.";
  }
  return res.redirect(resolveBackPath(req, "/posts"));
}

export async function addComment(req, res) {
  const postId = Number(req.params.id);
  const rawContent = typeof req.body.content === "string" ? req.body.content.trim() : "";
  const rawParentId = req.body.parentId ? Number(req.body.parentId) : null;
  const parentId = rawParentId && !Number.isNaN(rawParentId) ? rawParentId : null;
  const replyToUsername =
    typeof req.body.replyToUsername === "string" ? req.body.replyToUsername.trim() : null;

  if (Number.isNaN(postId)) {
    return res.status(404).send("Post not found.");
  }
  if (!rawContent) {
    req.session.authError = "Please write a comment before posting.";
    return res.redirect(`/posts/${postId}#comments`);
  }

  try {
    const created = await createCommentRecord({
      postId,
      authorId: req.session.userId,
      content: rawContent.slice(0, 1000),
      parentId,
      replyToUsername,
    });
    if (!created) {
      req.session.authError = "Unable to post comment.";
      return res.redirect(`/posts/${postId}#comments`);
    }
    void recordActivityLog({
      ...extractRequestMeta(req),
      targetUserId: req.session.userId,
      action: "COMMENT_CREATE",
      entityType: "COMMENT",
      entityId: created.id,
      summary: `Commented on post #${postId}.`,
      metadata: { postId, parentId: parentId || null },
    });
    return res.redirect(`/posts/${postId}#comment-${created.id}`);
  } catch (error) {
    console.error("Error adding comment:", error);
    req.session.authError = "Unable to post comment right now.";
    return res.redirect(`/posts/${postId}#comments`);
  }
}

export async function reactToComment(req, res) {
  const commentId = Number(req.params.commentId);
  const wantsJson = (req.get("accept") || "").includes("application/json");
  if (Number.isNaN(commentId)) {
    return wantsJson ? res.status(404).json({ ok: false }) : res.redirect("/posts");
  }

  try {
    const result = await toggleCommentReaction(commentId, req.session.userId);
    if (!result) {
      return wantsJson ? res.status(404).json({ ok: false }) : res.redirect("/posts");
    }
    if (wantsJson) {
      return res.json({ ok: true, ...result });
    }
    return res.redirect(`/posts/${result.postId}#comment-${commentId}`);
  } catch (error) {
    console.error("Error toggling comment reaction:", error);
    return wantsJson ? res.status(500).json({ ok: false }) : res.redirect("/posts");
  }
}

export async function editComment(req, res) {
  const commentId = Number(req.params.commentId);
  const rawContent = typeof req.body.content === "string" ? req.body.content.trim() : "";
  if (Number.isNaN(commentId)) {
    return res.redirect("/posts");
  }
  if (!rawContent) {
    req.session.authError = "Comment cannot be empty.";
    return res.redirect(resolveBackPath(req, "/posts"));
  }

  try {
    const result = await updateCommentById(commentId, req.session.userId, rawContent.slice(0, 1000));
    if (!result) return res.redirect("/posts");
    if (result.forbidden) {
      return res.status(403).send("You can only edit your own comment.");
    }
    return res.redirect(`/posts/${result.postId}#comment-${commentId}`);
  } catch (error) {
    console.error("Error editing comment:", error);
    return res.redirect("/posts");
  }
}

export async function deleteComment(req, res) {
  const commentId = Number(req.params.commentId);
  if (Number.isNaN(commentId)) {
    return res.redirect("/posts");
  }

  try {
    const result = await deleteCommentById(commentId, req.session.userId);
    if (!result) return res.redirect("/posts");
    if (result.forbidden) {
      return res.status(403).send("You can only delete your own comment.");
    }
    return res.redirect(`/posts/${result.postId}#comments`);
  } catch (error) {
    console.error("Error deleting comment:", error);
    return res.redirect("/posts");
  }
}
