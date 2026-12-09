export const FEED_CATEGORIES = [
  "For you",
  "Following",
  "Programming",
  "Design",
  "Lifestyle",
  "Productivity",
];

export const WHO_TO_FOLLOW = [
  {
    id: 1,
    username: "kalyar",
    name: "Kalyar Min",
    avatar: "/images/avatar-1.svg",
    role: "Staff Frontend Engineer",
    bio: "Writing about typography, accessible UI, and calm web software.",
    isFollowing: true,
  },
  {
    id: 2,
    username: "thura_dev",
    name: "Thura Aung",
    avatar: "/images/avatar-2.svg",
    role: "Backend Architect",
    bio: "Notes on Node.js, Express architecture, and clean API boundaries.",
    isFollowing: true,
  },
  {
    id: 3,
    username: "su_lin",
    name: "Su Lin Htet",
    avatar: "/images/avatar-3.svg",
    role: "Product Designer",
    bio: "Minimalist interfaces, editorial systems, and thoughtful whitespace.",
    isFollowing: false,
  },
  {
    id: 4,
    username: "nyan_lin",
    name: "Nyan Lin Htoo",
    avatar: "/images/avatar-4.svg",
    role: "Independent Writer",
    bio: "Essays on slow tech, daily writing habits, and deep work.",
    isFollowing: false,
  },
];

export const RECOMMENDED_TOPICS = [
  "Programming",
  "Design",
  "Lifestyle",
  "JavaScript",
  "Typography",
  "Express",
  "Minimalism",
  "Productivity",
];

const authorById = Object.fromEntries(WHO_TO_FOLLOW.map((a) => [a.id, a]));

export const MOCK_POSTS = [
  {
    id: 1,
    title: "Designing Distraction-Free Editorial Feeds That Respect Attention",
    subtitle: "Why restrained typography and generous whitespace outlast flashy UI trends",
    excerpt:
      "Great reading interfaces get out of the way. By pairing clear typographic hierarchy with quiet dividers, readers scan effortlessly without fatigue.",
    content:
      "Great reading interfaces get out of the way. By pairing clear typographic contrast with predictable rhythm and subtle metadata, readers can focus on ideas instead of chrome.",
    authorId: 3,
    authorName: authorById[3].name,
    authorAvatar: authorById[3].avatar,
    author: {
      id: 3,
      username: authorById[3].username,
      fullName: authorById[3].name,
      avatar: authorById[3].avatar,
    },
    category: "Design",
    topic: "Typography",
    createdAt: new Date("2026-11-25T09:30:00Z"),
    readTime: "4 min read",
    likesCount: 148,
    commentsCount: 24,
    thumbnailUrl: "/images/thumb-1.svg",
    fromFollowing: false,
  },
  {
    id: 2,
    title: "Prototyping Express Views with Mock Data Before Adding a Database",
    subtitle: "Shape your UI and view contracts fast without touching migrations",
    excerpt:
      "Decoupling template iteration from database schemas lets you test empty states, long headlines, and layout balance in minutes.",
    content:
      "Before wiring up migrations or ORM queries, shaping your view models with realistic mock data exposes layout bugs early—long titles, missing avatars, and empty states.",
    authorId: 2,
    authorName: authorById[2].name,
    authorAvatar: authorById[2].avatar,
    author: {
      id: 2,
      username: authorById[2].username,
      fullName: authorById[2].name,
      avatar: authorById[2].avatar,
    },
    category: "Programming",
    topic: "Express",
    createdAt: new Date("2026-11-24T14:15:00Z"),
    readTime: "5 min read",
    likesCount: 112,
    commentsCount: 19,
    thumbnailUrl: "/images/thumb-2.svg",
    fromFollowing: true,
  },
  {
    id: 3,
    title: "One Tiny CSS Rule for Calmer Reading Flows",
    subtitle: "Measure, line height, and why 68 characters still wins on desktop",
    excerpt:
      "A quick 1-minute reminder on why constraining line length makes long-form technical writing dramatically easier to finish.",
    content:
      "You don't need complex layout grids for readable prose. Keeping paragraphs between 60 and 72 characters lets the eye track naturally from line to line.",
    authorId: 1,
    authorName: authorById[1].name,
    authorAvatar: authorById[1].avatar,
    author: {
      id: 1,
      username: authorById[1].username,
      fullName: authorById[1].name,
      avatar: authorById[1].avatar,
    },
    category: "Design",
    topic: "Minimalism",
    createdAt: new Date("2026-11-23T11:00:00Z"),
    readTime: "1 min read",
    likesCount: 95,
    commentsCount: 11,
    thumbnailUrl: "/images/thumb-3.svg",
    fromFollowing: true,
  },
  {
    id: 4,
    title: "Morning Pages for Software Engineers: Thinking Away From the IDE",
    subtitle: "How 15 minutes of analog writing sharpens architecture decisions",
    excerpt:
      "Stepping away from notifications and writing plain prose before opening your editor helps surface hidden assumptions early.",
    content:
      "Before diving into pull requests, spending fifteen quiet minutes writing out what problem you are actually trying to solve saves hours of refactoring later.",
    authorId: 4,
    authorName: authorById[4].name,
    authorAvatar: authorById[4].avatar,
    author: {
      id: 4,
      username: authorById[4].username,
      fullName: authorById[4].name,
      avatar: authorById[4].avatar,
    },
    category: "Lifestyle",
    topic: "Minimalism",
    createdAt: new Date("2026-11-21T08:20:00Z"),
    readTime: "3 min read",
    likesCount: 84,
    commentsCount: 15,
    thumbnailUrl: "/images/thumb-4.svg",
    fromFollowing: false,
  },
  {
    id: 5,
    title: "Structuring Clean Partials in Server-Rendered Node.js Applications",
    subtitle: "Keep your Express + EJS templates modular as features scale",
    excerpt:
      "Separating navigation, feed cards, and layout helpers keeps server-rendered views fast, readable, and effortless to maintain.",
    content:
      "Server-rendered Node.js apps stay remarkably fast and simple when templates are modular and each partial owns a single responsibility.",
    authorId: 2,
    authorName: authorById[2].name,
    authorAvatar: authorById[2].avatar,
    author: {
      id: 2,
      username: authorById[2].username,
      fullName: authorById[2].name,
      avatar: authorById[2].avatar,
    },
    category: "Programming",
    topic: "JavaScript",
    createdAt: new Date("2026-11-19T16:45:00Z"),
    readTime: "6 min read",
    likesCount: 73,
    commentsCount: 9,
    thumbnailUrl: "/images/thumb-5.svg",
    fromFollowing: true,
  },
  {
    id: 6,
    title: "A Quiet Evening Routine for Sustainable Deep Work",
    subtitle: "Shutting down tabs, logging tomorrow's first task, and resting well",
    excerpt:
      "Ending the workday intentionally is the simplest productivity habit nobody talks about—and it takes less than five minutes.",
    content:
      "Closing your open tasks with a short written note for tomorrow morning eliminates mental carryover and helps you start fresh.",
    authorId: 4,
    authorName: authorById[4].name,
    authorAvatar: authorById[4].avatar,
    author: {
      id: 4,
      username: authorById[4].username,
      fullName: authorById[4].name,
      avatar: authorById[4].avatar,
    },
    category: "Productivity",
    topic: "Productivity",
    createdAt: new Date("2026-11-17T19:10:00Z"),
    readTime: "2 min read",
    likesCount: 61,
    commentsCount: 7,
    thumbnailUrl: "/images/thumb-6.svg",
    fromFollowing: false,
  },
];

function parseMinutes(readTimeLabel) {
  const num = parseInt(readTimeLabel, 10);
  return Number.isNaN(num) ? 5 : num;
}

export function getHomeFeedData({ category = "For you", q = "", sort = "latest" } = {}) {
  const normalizedCategory = category.trim() || "For you";
  const normalizedQuery = q.trim().toLowerCase();
  const normalizedSort = ["latest", "popular", "quick"].includes(sort) ? sort : "latest";

  let filteredPosts = MOCK_POSTS.filter((post) => {
    let matchesCategory = true;
    if (normalizedCategory === "Following") {
      matchesCategory = post.fromFollowing;
    } else if (normalizedCategory !== "For you" && normalizedCategory !== "All") {
      matchesCategory =
        post.category.toLowerCase() === normalizedCategory.toLowerCase() ||
        post.topic.toLowerCase() === normalizedCategory.toLowerCase();
    }

    if (!matchesCategory) return false;
    if (!normalizedQuery) return true;

    const haystack = [
      post.title,
      post.subtitle,
      post.excerpt,
      post.authorName,
      post.category,
      post.topic,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });

  filteredPosts = [...filteredPosts].sort((a, b) => {
    if (normalizedSort === "popular") return b.likesCount - a.likesCount;
    if (normalizedSort === "quick") return parseMinutes(a.readTime) - parseMinutes(b.readTime);
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return {
    posts: filteredPosts,
    categories: FEED_CATEGORIES,
    recommendedTopics: RECOMMENDED_TOPICS,
    whoToFollow: WHO_TO_FOLLOW,
    filters: {
      category: normalizedCategory,
      q: q.trim(),
      sort: normalizedSort,
    },
  };
}
