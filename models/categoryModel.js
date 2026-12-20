import prisma from "../lib/prisma.js";
import { FASHION_CATEGORIES } from "./postModel.js";

const MIN_CATEGORY_LENGTH = 2;
const MAX_CATEGORY_LENGTH = 40;

export function normalizeCategoryName(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ");
}

export function slugifyCategory(name) {
  return normalizeCategoryName(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function validateCategoryName(raw) {
  const name = normalizeCategoryName(raw);
  if (!name || name.length < MIN_CATEGORY_LENGTH || name.length > MAX_CATEGORY_LENGTH) {
    return {
      ok: false,
      reason: "INVALID_NAME",
      message: `Category name must be between ${MIN_CATEGORY_LENGTH} and ${MAX_CATEGORY_LENGTH} characters.`,
    };
  }
  const slug = slugifyCategory(name);
  if (!slug) {
    return {
      ok: false,
      reason: "INVALID_NAME",
      message: "Category name must include at least one letter or number.",
    };
  }
  return { ok: true, name, slug };
}

/**
 * Ensures the Category table is populated with the default fashion categories
 * when empty (e.g. fresh test database or first boot after migration).
 */
export async function ensureDefaultCategories() {
  const count = await prisma.category.count();
  if (count > 0) return;

  await prisma.category.createMany({
    data: FASHION_CATEGORIES.map((name) => ({
      name,
      slug: slugifyCategory(name),
    })),
    skipDuplicates: true,
  });
}

/**
 * Returns all category names ordered by creation order.
 */
export async function getAllCategoryNames() {
  try {
    await ensureDefaultCategories();
    const rows = await prisma.category.findMany({
      orderBy: { id: "asc" },
      select: { name: true },
    });
    return rows.length > 0 ? rows.map((r) => r.name) : [...FASHION_CATEGORIES];
  } catch (error) {
    console.error("Failed to load categories from database, falling back to defaults:", error);
    return [...FASHION_CATEGORIES];
  }
}

/**
 * Lists categories with attached story counts, search, sorting, and pagination.
 */
export async function findAdminCategories({
  q = "",
  sort = "newest",
  page = 1,
  pageSize = 10,
} = {}) {
  await ensureDefaultCategories();

  const cleanQ = typeof q === "string" ? q.trim() : "";
  const where = cleanQ
    ? {
        OR: [
          { name: { contains: cleanQ, mode: "insensitive" } },
          { slug: { contains: cleanQ, mode: "insensitive" } },
        ],
      }
    : {};

  const orderByMap = {
    newest: { createdAt: "desc" },
    oldest: { createdAt: "asc" },
    title_asc: { name: "asc" },
    title_desc: { name: "desc" },
  };

  const [allMatching, postCountsRaw] = await Promise.all([
    prisma.category.findMany({
      where,
      orderBy: orderByMap[sort] || { createdAt: "desc" },
    }),
    prisma.post.groupBy({
      by: ["category"],
      _count: { id: true },
    }),
  ]);

  const countMap = new Map(postCountsRaw.map((row) => [row.category, row._count.id]));
  let enriched = allMatching.map((cat) => ({
    ...cat,
    postCount: countMap.get(cat.name) || 0,
  }));

  if (sort === "most_posts") {
    enriched = enriched.sort((a, b) => b.postCount - a.postCount || a.name.localeCompare(b.name));
  }

  const totalItems = enriched.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (safePage - 1) * pageSize;
  const categories = enriched.slice(start, start + pageSize);

  return {
    categories,
    pagination: {
      totalItems,
      pageSize,
      currentPage: safePage,
      totalPages,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages,
    },
  };
}

/**
 * Creates a new category with case-insensitive uniqueness validation.
 */
export async function createCategoryAsAdmin(rawName) {
  const check = validateCategoryName(rawName);
  if (!check.ok) return check;

  await ensureDefaultCategories();

  const existing = await prisma.category.findFirst({
    where: {
      OR: [
        { name: { equals: check.name, mode: "insensitive" } },
        { slug: check.slug },
      ],
    },
    select: { id: true, name: true },
  });

  if (existing) {
    return {
      ok: false,
      reason: "DUPLICATE",
      message: `Category "${existing.name}" already exists.`,
    };
  }

  const category = await prisma.category.create({
    data: { name: check.name, slug: check.slug },
  });

  return { ok: true, category };
}

/**
 * Renames a category and cascades the name change to all associated posts.
 */
export async function updateCategoryAsAdmin(categoryId, rawName) {
  const check = validateCategoryName(rawName);
  if (!check.ok) return check;

  const existing = await prisma.category.findUnique({
    where: { id: categoryId },
  });

  if (!existing) {
    return { ok: false, reason: "NOT_FOUND", message: "Category not found." };
  }

  const duplicate = await prisma.category.findFirst({
    where: {
      id: { not: categoryId },
      OR: [
        { name: { equals: check.name, mode: "insensitive" } },
        { slug: check.slug },
      ],
    },
    select: { id: true, name: true },
  });

  if (duplicate) {
    return {
      ok: false,
      reason: "DUPLICATE",
      message: `Another category named "${duplicate.name}" already exists.`,
    };
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.category.update({
      where: { id: categoryId },
      data: { name: check.name, slug: check.slug },
    });

    let updatedPostsCount = 0;
    if (existing.name !== check.name) {
      const postUpdate = await tx.post.updateMany({
        where: { category: existing.name },
        data: { category: check.name },
      });
      updatedPostsCount = postUpdate.count;
    }

    return { category: updated, updatedPostsCount };
  });

  return {
    ok: true,
    category: result.category,
    previousName: existing.name,
    updatedPostsCount: result.updatedPostsCount,
  };
}

/**
 * Deletes an unused category. Refuses deletion when stories still reference it.
 */
export async function deleteCategoryAsAdmin(categoryId) {
  const existing = await prisma.category.findUnique({
    where: { id: categoryId },
  });

  if (!existing) {
    return { ok: false, reason: "NOT_FOUND", message: "Category not found." };
  }

  const postCount = await prisma.post.count({
    where: { category: existing.name },
  });

  if (postCount > 0) {
    return {
      ok: false,
      reason: "IN_USE",
      postCount,
      category: existing,
      message: `Cannot delete "${existing.name}" because ${postCount} story(ies) still use it.`,
    };
  }

  await prisma.category.delete({ where: { id: categoryId } });
  return { ok: true, deletedCategory: existing };
}
