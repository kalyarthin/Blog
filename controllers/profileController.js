import bcrypt from "bcryptjs";
import { resolveImageInput } from "../lib/validators.js";
import {
  attachPostInteractionState,
  findAuthorProfileById,
  findPostsByAuthor,
  findSavedPostsByUser,
} from "../models/postModel.js";
import {
  clearUserProfileField,
  deleteAllNotifications,
  deleteNotificationById,
  deleteProfileViewEntry,
  findProfileViewers,
  findUserAuthById,
  findUserByEmail,
  findUserById,
  findUserNotifications,
  formatTitleCase,
  getFollowSummary,
  markAllNotificationsRead,
  markNotificationReadAndFindLink,
  normalizeDetailPrivacy,
  PRIVACY_TRACKED_FIELDS,
  PROFILE_OPTIONAL_FIELDS,
  recordProfileView,
  RELATIONSHIP_OPTIONS,
  respondToFollowRequest,
  toggleFollowUser,
  updateProfileViewsSetting,
  updateUserDetailPrivacy,
  updateUserEmail,
  updateUserPassword,
  updateUserProfile,
  VISIBILITY_OPTIONS,
} from "../models/userModel.js";

const GMAIL_REGEX = /^[^\s@]+@gmail\.com$/i;

const DETAIL_LABELS = {
  bio: "Bio",
  work: "Work",
  education: "Education",
  location: "Lives in",
  hometown: "From",
  relationship: "Relationship",
  birthday: "Birthday",
  website: "Website",
  phone: "Phone",
  email: "Email",
};

function parseOptionalBirthday(rawDate) {
  const trimmed = typeof rawDate === "string" ? rawDate.trim() : "";
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { ok: false, error: "Please enter a valid birthday date." };
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: "Please enter a valid birthday date." };
  }
  return { ok: true, value: trimmed };
}

function cleanOptionalText(val, maxLen = 240) {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function parseOptionalWebsite(rawUrl) {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return { ok: true, value: null };
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Website must be a valid URL." };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: "Please enter a valid website URL (e.g. https://example.com)." };
  }
}

export async function showAuthorProfile(req, res) {
  const authorId = Number(req.params.id);
  if (Number.isNaN(authorId)) {
    return res.status(404).send("Author not found.");
  }

  try {
    const user = await findAuthorProfileById(authorId);
    if (!user) {
      return res.status(404).send("Author not found.");
    }

    const isOwner = Boolean(req.session.userId && req.session.userId === user.id);
    if (req.session.userId && !isOwner) {
      await recordProfileView(user.id, req.session.userId);
    }

    const privacyMap = normalizeDetailPrivacy(
      user.detailPrivacy,
      user.introVisibility || "PUBLIC",
    );

    const safeUser = { ...user };
    if (!isOwner) {
      for (const field of PRIVACY_TRACKED_FIELDS) {
        if (privacyMap[field] === "ONLY_ME") {
          safeUser[field] = null;
        }
      }
    }

    const [rawPosts, rawSavedPosts, profileViewers, followSummary] = await Promise.all([
      findPostsByAuthor(authorId, isOwner),
      isOwner ? findSavedPostsByUser(authorId) : Promise.resolve([]),
      isOwner && user.profileViewsEnabled ? findProfileViewers(authorId) : Promise.resolve([]),
      getFollowSummary(authorId, req.session.userId || null),
    ]);
    const [posts, savedPosts] = await Promise.all([
      attachPostInteractionState(rawPosts, req.session.userId || null),
      isOwner ? attachPostInteractionState(rawSavedPosts, req.session.userId || null) : Promise.resolve([]),
    ]);
    const activeTab = isOwner && req.query.tab === "saved" ? "saved" : "posts";

    return res.render("posts/profile", {
      title: `${formatTitleCase(user.username)} · Profile`,
      user: safeUser,
      posts,
      savedPosts,
      activeTab,
      profileViewers,
      followSummary,
      isOwner,
      privacyMap,
      relationshipOptions: RELATIONSHIP_OPTIONS,
    });
  } catch (error) {
    console.error("Error loading profile:", error);
    return res.status(500).send("Unable to load profile.");
  }
}

export async function updateProfile(req, res) {
  const userId = req.session.userId;
  const cleanUsername = formatTitleCase(req.body.username);

  if (cleanUsername.length < 2) {
    req.session.authError = "Name must be at least 2 characters long.";
    return res.redirect(`/profile/${userId}`);
  }

  const avatarModified = req.body.avatarUrlModified === "true";
  const coverModified = req.body.coverUrlModified === "true";

  let avatarCheck = { ok: true, value: undefined };
  if (avatarModified) {
    avatarCheck = await resolveImageInput(req.body.avatarUrl);
    if (!avatarCheck.ok) {
      req.session.authError = `Profile photo: ${avatarCheck.error}`;
      return res.redirect(`/profile/${userId}`);
    }
  }

  let coverCheck = { ok: true, value: undefined };
  if (coverModified) {
    coverCheck = await resolveImageInput(req.body.coverUrl);
    if (!coverCheck.ok) {
      req.session.authError = `Cover photo: ${coverCheck.error}`;
      return res.redirect(`/profile/${userId}`);
    }
  }

  const websiteCheck = parseOptionalWebsite(req.body.website);
  if (!websiteCheck.ok) {
    req.session.authError = websiteCheck.error;
    return res.redirect(`/profile/${userId}`);
  }

  const rawRelationship = typeof req.body.relationship === "string" ? req.body.relationship.trim() : "";
  const safeRelationship = RELATIONSHIP_OPTIONS.includes(rawRelationship) ? rawRelationship : null;

  const birthdayCheck = parseOptionalBirthday(req.body.birthday);
  if (!birthdayCheck.ok) {
    req.session.authError = birthdayCheck.error;
    return res.redirect(`/profile/${userId}`);
  }

  try {
    const existing = await findUserById(userId);
    const nextPrivacy = normalizeDetailPrivacy(
      existing?.detailPrivacy,
      existing?.introVisibility || "PUBLIC",
    );

    for (const field of PRIVACY_TRACKED_FIELDS) {
      const submitted = req.body[`privacy_${field}`];
      if (VISIBILITY_OPTIONS.includes(submitted)) {
        nextPrivacy[field] = submitted;
      }
    }

    const profilePayload = {
      username: cleanUsername,
      bio: cleanOptionalText(req.body.bio, 300),
      work: cleanOptionalText(req.body.work, 120),
      education: cleanOptionalText(req.body.education, 120),
      location: cleanOptionalText(req.body.location, 120),
      hometown: cleanOptionalText(req.body.hometown, 120),
      relationship: safeRelationship,
      birthday: birthdayCheck.value,
      website: websiteCheck.value,
      phone: cleanOptionalText(req.body.phone, 40),
      detailPrivacy: nextPrivacy,
    };

    if (avatarModified) {
      profilePayload.avatarUrl = avatarCheck.value;
    }
    if (coverModified) {
      profilePayload.coverUrl = coverCheck.value;
    }

    const updated = await updateUserProfile(userId, profilePayload);

    req.session.username = formatTitleCase(updated.username);
    req.session.avatarUrl = updated.avatarUrl || null;
    req.session.status = "Profile details updated.";
    return res.redirect(`/profile/${userId}`);
  } catch (error) {
    console.error("Error updating profile:", error);
    req.session.authError = "Unable to update profile details right now.";
    return res.redirect(`/profile/${userId}`);
  }
}

export async function updateProfilePhoto(req, res) {
  const userId = req.session.userId;
  const target = typeof req.body.target === "string" ? req.body.target.trim() : "";

  if (target !== "avatarUrl" && target !== "coverUrl") {
    req.session.authError = "Invalid photo target.";
    return res.redirect(`/profile/${userId}`);
  }

  const photoCheck = await resolveImageInput(req.body.photoUrl);
  if (!photoCheck.ok || !photoCheck.value) {
    req.session.authError = photoCheck.error || "Please choose or upload a valid photo.";
    return res.redirect(`/profile/${userId}`);
  }

  try {
    const updated = await updateUserProfile(userId, {
      [target]: photoCheck.value,
    });

    if (target === "avatarUrl") {
      req.session.avatarUrl = updated.avatarUrl || null;
      req.session.status = "Profile picture updated.";
    } else {
      req.session.status = "Cover photo updated.";
    }

    return res.redirect(`/profile/${userId}`);
  } catch (error) {
    console.error("Error updating profile photo:", error);
    req.session.authError = "Unable to update photo right now.";
    return res.redirect(`/profile/${userId}`);
  }
}

export async function deleteProfileDetail(req, res) {
  const userId = req.session.userId;
  const field = typeof req.body.field === "string" ? req.body.field.trim() : "";

  if (field !== "all" && !PROFILE_OPTIONAL_FIELDS.includes(field)) {
    req.session.authError = "Invalid profile field selected.";
    return res.redirect(`/profile/${userId}`);
  }

  try {
    const updated = await clearUserProfileField(userId, field);
    if (field === "avatarUrl" || field === "all") {
      req.session.avatarUrl = updated.avatarUrl || null;
    }
    req.session.status =
      field === "all"
        ? "All optional profile details removed."
        : "Profile detail removed.";
    return res.redirect(`/profile/${userId}`);
  } catch (error) {
    console.error("Error deleting profile detail:", error);
    req.session.authError = "Unable to remove profile detail right now.";
    return res.redirect(`/profile/${userId}`);
  }
}

export async function updateProfileDetailPrivacy(req, res) {
  const userId = req.session.userId;
  const field = typeof req.body.field === "string" ? req.body.field.trim() : "";
  const visibility =
    typeof req.body.visibility === "string" ? req.body.visibility.trim() : "";

  if (!PRIVACY_TRACKED_FIELDS.includes(field) || !VISIBILITY_OPTIONS.includes(visibility)) {
    req.session.authError = "Invalid privacy setting selected.";
    return res.redirect(`/profile/${userId}`);
  }

  try {
    await updateUserDetailPrivacy(userId, field, visibility);
    const label = DETAIL_LABELS[field] || field;
    const visText = visibility === "ONLY_ME" ? "Only Me" : "Public";
    req.session.status = `${label} visibility set to ${visText}.`;
    return res.redirect(`/profile/${userId}`);
  } catch (error) {
    console.error("Error updating profile detail privacy:", error);
    req.session.authError = "Unable to update privacy setting right now.";
    return res.redirect(`/profile/${userId}`);
  }
}

export async function showSettingsPage(req, res) {
  try {
    const user = await findUserById(req.session.userId);
    if (!user) {
      return res.redirect("/auth/login");
    }

    return res.render("settings", {
      title: "Setting",
      user,
    });
  } catch (error) {
    console.error("Error loading settings page:", error);
    return res.status(500).send("Unable to load settings.");
  }
}

export async function updateSettings(req, res) {
  const userId = req.session.userId;
  const enabled =
    req.body.profileViewsEnabled === "on" ||
    req.body.profileViewsEnabled === "true";

  try {
    await updateProfileViewsSetting(userId, enabled);
    req.session.status = enabled
      ? "Profile view history is turned ON."
      : "Profile view history is turned OFF.";
    return res.redirect("/settings");
  } catch (error) {
    console.error("Error updating settings:", error);
    req.session.authError = "Unable to update settings right now.";
    return res.redirect("/settings");
  }
}

export async function updateAccountEmail(req, res) {
  const userId = req.session.userId;
  const newEmail = typeof req.body.newEmail === "string" ? req.body.newEmail.trim().toLowerCase() : "";

  if (!GMAIL_REGEX.test(newEmail)) {
    req.session.authError = "Email must include @ and gmail.com (e.g. name@gmail.com).";
    return res.redirect("/settings");
  }

  try {
    const user = await findUserAuthById(userId);
    if (!user) return res.redirect("/auth/login");

    if (newEmail === user.email.toLowerCase()) {
      req.session.authError = "New Gmail must be different from your current Gmail.";
      return res.redirect("/settings");
    }

    const existing = await findUserByEmail(newEmail);
    if (existing && existing.id !== userId) {
      req.session.authError = "This Gmail is already used by another account.";
      return res.redirect("/settings");
    }

    await updateUserEmail(userId, newEmail);
    req.session.email = newEmail;
    req.session.status = `Successful! Gmail updated to ${newEmail}.`;
    return res.redirect("/settings");
  } catch (error) {
    console.error("Error updating account email:", error);
    req.session.authError = "Unable to update Gmail right now.";
    return res.redirect("/settings");
  }
}

export async function updateAccountPassword(req, res) {
  const userId = req.session.userId;
  const currentPassword = typeof req.body.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body.newPassword === "string" ? req.body.newPassword : "";
  const confirmPassword = typeof req.body.confirmPassword === "string" ? req.body.confirmPassword : "";

  if (newPassword.length < 6) {
    req.session.authError = "New password must be at least 6 characters long.";
    return res.redirect("/settings");
  }

  if (newPassword !== confirmPassword) {
    req.session.authError = "New password and confirm password do not match.";
    return res.redirect("/settings");
  }

  try {
    const user = await findUserAuthById(userId);
    if (!user) return res.redirect("/auth/login");

    if (user.password) {
      if (!currentPassword) {
        req.session.authError = "Please enter your current password.";
        return res.redirect("/settings");
      }
      const matches = await bcrypt.compare(currentPassword, user.password);
      if (!matches) {
        req.session.authError = "Current password is incorrect.";
        return res.redirect("/settings");
      }
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await updateUserPassword(userId, hashed);
    req.session.status = "Successful! Password updated.";
    return res.redirect("/settings");
  } catch (error) {
    console.error("Error updating account password:", error);
    req.session.authError = "Unable to update password right now.";
    return res.redirect("/settings");
  }
}

export async function toggleFollow(req, res) {
  const targetId = Number(req.params.id);
  const viewerId = req.session.userId;
  const rawRedirect = typeof req.body.redirectTo === "string" ? req.body.redirectTo : "";
  const safeRedirect =
    rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
      ? rawRedirect
      : `/profile/${Number.isNaN(targetId) ? viewerId : targetId}`;

  if (Number.isNaN(targetId)) {
    return res.redirect(`/profile/${viewerId}`);
  }

  if (targetId === Number(viewerId)) {
    req.session.authError = "You cannot follow yourself.";
    return res.status(400).redirect(safeRedirect);
  }

  try {
    const targetUser = await findUserById(targetId);
    if (!targetUser) {
      return res.status(404).send("Author not found.");
    }

    const result = await toggleFollowUser(viewerId, targetId);
    if (result.reason === "SELF_FOLLOW") {
      req.session.authError = "You cannot follow yourself.";
      return res.status(400).redirect(safeRedirect);
    }

    const targetName = formatTitleCase(targetUser.username);
    req.session.status =
      result.status === "PENDING"
        ? `Successful! Follow request sent to ${targetName}.`
        : `Successful! Updated follow status for ${targetName}.`;
    return res.redirect(safeRedirect);
  } catch (error) {
    console.error("Error toggling follow:", error);
    req.session.authError = "Unable to update follow request right now.";
    return res.redirect(`/profile/${targetId}`);
  }
}

export async function respondFollowRequest(req, res) {
  const recipientId = req.session.userId;
  const actorId = Number(req.body.actorId);
  const action = typeof req.body.action === "string" ? req.body.action.trim() : "";

  if (Number.isNaN(actorId) || !["accept", "decline"].includes(action)) {
    return res.redirect("/");
  }

  try {
    const [actorUser, result] = await Promise.all([
      findUserById(actorId),
      respondToFollowRequest(recipientId, actorId, action),
    ]);
    if (result.ok) {
      const actorName = actorUser ? formatTitleCase(actorUser.username) : "User";
      req.session.status = result.accepted
        ? `Accepted follow request from ${actorName}.`
        : `Declined follow request from ${actorName}.`;
    }
  } catch (error) {
    console.error("Error responding to follow request:", error);
    req.session.authError = "Unable to respond to follow request right now.";
  }

  const rawRedirect = typeof req.body.redirectTo === "string" ? req.body.redirectTo : "";
  const safeRedirect =
    rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
      ? rawRedirect
      : req.get("referer") || `/profile/${recipientId}`;
  return res.redirect(safeRedirect);
}

export async function openNotification(req, res) {
  const notiId = Number(req.params.id);
  if (Number.isNaN(notiId)) {
    return res.redirect("/");
  }

  try {
    const linkUrl = await markNotificationReadAndFindLink(notiId, req.session.userId);
    return res.redirect(linkUrl || "/");
  } catch (error) {
    console.error("Error opening notification:", error);
    return res.redirect("/");
  }
}

function safeRefererPath(req, fallback = "/") {
  const referer = req.get("referer");
  if (!referer) return fallback;
  try {
    const refUrl = new URL(referer);
    return refUrl.pathname + refUrl.search;
  } catch {
    return referer.startsWith("/") && !referer.startsWith("//") ? referer : fallback;
  }
}

const NOTI_PREVIEW_LIMIT = 5;

function renderNotificationItemHtml(req, res, item) {
  return new Promise((resolve) => {
    req.app.render(
      "partials/notificationItem",
      {
        ...res.locals,
        item,
        tr: res.locals.t,
        currentUrl: safeRefererPath(req, "/"),
      },
      (err, html) => resolve(err ? "" : html),
    );
  });
}

export async function readAllNotifications(req, res) {
  try {
    await markAllNotificationsRead(req.session.userId);
  } catch (error) {
    console.error("Error marking notifications read:", error);
  }
  return res.redirect(safeRefererPath(req, "/"));
}

export async function showNotificationsPage(req, res) {
  try {
    const [user, allNotifications] = await Promise.all([
      findUserById(req.session.userId),
      findUserNotifications(req.session.userId, 100),
    ]);
    if (!user) {
      return res.redirect("/auth/login");
    }
    return res.render("notifications", {
      title: "Notifications",
      user,
      allNotifications,
      formatName: formatTitleCase,
    });
  } catch (error) {
    console.error("Error loading notifications page:", error);
    return res.redirect("/");
  }
}

export async function deleteNotification(req, res) {
  const notiId = Number(req.params.id);
  const wantsJson = (req.get("accept") || "").includes("application/json");

  if (Number.isNaN(notiId)) {
    if (wantsJson) return res.status(400).json({ ok: false });
    return res.redirect("/notifications");
  }

  try {
    await deleteNotificationById(notiId, req.session.userId);
    if (wantsJson) {
      const remaining = await findUserNotifications(req.session.userId, 100);
      const unreadCount = remaining.filter((n) => !n.isRead).length;
      // Next notification that slides up into the 5-item bell preview after a deletion
      const backfillItem = remaining[NOTI_PREVIEW_LIMIT - 1] || null;
      const backfillHtml = backfillItem ? await renderNotificationItemHtml(req, res, backfillItem) : "";
      return res.json({
        ok: true,
        totalCount: remaining.length,
        unreadCount,
        previewLimit: NOTI_PREVIEW_LIMIT,
        backfillId: backfillItem ? backfillItem.id : null,
        backfillHtml,
      });
    }
  } catch (error) {
    console.error("Error deleting notification:", error);
    if (wantsJson) return res.status(500).json({ ok: false });
  }

  const referer = req.get("referer");
  if (referer) {
    try {
      const refUrl = new URL(referer);
      return res.redirect(refUrl.pathname + refUrl.search);
    } catch {
      if (referer.startsWith("/") && !referer.startsWith("//")) {
        return res.redirect(referer);
      }
    }
  }
  return res.redirect("/notifications");
}

export async function clearAllNotifications(req, res) {
  try {
    await deleteAllNotifications(req.session.userId);
  } catch (error) {
    console.error("Error clearing notifications:", error);
  }
  return res.redirect("/notifications");
}

export async function deleteProfileView(req, res) {
  const viewerId = Number(req.params.viewerId);
  const wantsJson = (req.get("accept") || "").includes("application/json");

  if (Number.isNaN(viewerId)) {
    if (wantsJson) return res.status(400).json({ ok: false });
    return res.redirect(`/profile/${req.session.userId}`);
  }

  try {
    await deleteProfileViewEntry(req.session.userId, viewerId);
    if (wantsJson) {
      const viewers = await findProfileViewers(req.session.userId);
      return res.json({
        ok: true,
        remainingCount: viewers.length,
      });
    }
  } catch (error) {
    console.error("Error deleting profile view entry:", error);
    if (wantsJson) return res.status(500).json({ ok: false });
  }

  return res.redirect(`/profile/${req.session.userId}`);
}
