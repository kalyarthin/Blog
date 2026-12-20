import {
  attachPostInteractionState,
  findFeaturedPosts,
  findRecentPosts,
} from "../models/postModel.js";
import { getAllCategoryNames } from "../models/categoryModel.js";

const FEATURED_IMAGES = [
  "/images/featured-luxury.jpg",
  "/images/featured-streetwear.jpg",
  "/images/featured-minimalist.jpg",
];

const CATEGORY_COVER_IMAGES = {
  Luxury: "/images/featured-luxury.jpg",
  "Haute Couture": "/images/featured-luxury.jpg",
  Accessories: "/images/featured-luxury.jpg",
  Streetwear: "/images/featured-streetwear.jpg",
  Runway: "/images/featured-streetwear.jpg",
  Minimalist: "/images/featured-minimalist.jpg",
  Vintage: "/images/featured-minimalist.jpg",
  Sustainable: "/images/featured-minimalist.jpg",
};

function resolveFeaturedCover(category, index) {
  return CATEGORY_COVER_IMAGES[category] || FEATURED_IMAGES[index % FEATURED_IMAGES.length];
}

const FEATURED_FALLBACK_CARDS = [
  {
    category: "Technology",
    title: "Building Practical Tools & Modern Workflows",
    excerpt: "Ideas, engineering notes, and thoughtful perspectives from everyday builders.",
    coverImage: "/images/featured-streetwear.jpg",
  },
  {
    category: "Luxury",
    title: "Timeless Craftsmanship & Quiet Design",
    excerpt: "Curated design, architecture, and heirloom pieces built to last across seasons.",
    coverImage: "/images/featured-luxury.jpg",
  },
  {
    category: "Minimalist",
    title: "Intentional Living & Creative Routines",
    excerpt: "Fewer distractions, clearer habits, and stories across lifestyle and culture.",
    coverImage: "/images/featured-minimalist.jpg",
  },
];

export async function showHomePage(req, res) {
  const viewerId = req.session?.userId || null;
  try {
    const [rawFeaturedPosts, rawRecentPosts, fashionCategories] = await Promise.all([
      findFeaturedPosts(3),
      findRecentPosts(4),
      getAllCategoryNames(),
    ]);

    // Single batched query for all 9 posts instead of 2 separate round-trips
    const combined = await attachPostInteractionState(
      [...rawFeaturedPosts, ...rawRecentPosts],
      viewerId,
    );
    const enrichedFeatured = combined.slice(0, rawFeaturedPosts.length);
    const recentPosts = combined.slice(rawFeaturedPosts.length);

    const featuredPosts = enrichedFeatured.map((post, index) => ({
      ...post,
      coverImage: post.imageUrl || resolveFeaturedCover(post.category, index),
    }));

    return res.render("index", {
      title: "Home",
      fashionCategories,
      featuredPosts,
      featuredFallbacks: FEATURED_FALLBACK_CARDS,
      recentPosts,
      filters: { category: "", q: "" },
    });
  } catch (error) {
    console.error("Error loading home page:", error);
    return res.render("index", {
      title: "Home",
      fashionCategories: res.locals.fashionCategories || [],
      featuredPosts: [],
      featuredFallbacks: FEATURED_FALLBACK_CARDS,
      recentPosts: [],
      filters: { category: "", q: "" },
    });
  }
}
