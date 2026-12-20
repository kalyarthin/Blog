import "dotenv/config";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma.js";
import { FASHION_CATEGORIES } from "../models/postModel.js";

const SEED_PASSWORD = "123456";
const toSeedGmail = (name) => `${name.toLowerCase().replace(/[^a-z0-9]/g, "")}@gmail.com`;

const ADMIN_SEED_ACCOUNT = {
  username: "Editorial Admin",
  email: "admin@gmail.com",
  avatarUrl: "/images/avatar-1.jpg",
  role: "ADMIN",
};

const FASHION_WRITERS = [
  {
    username: "Su Lin",
    email: toSeedGmail("Su Lin"), // sulin@gmail.com
    legacyEmail: "su.lin.fashion@gmail.com",
    avatarUrl: "/images/avatar-3.jpg",
  },
  {
    username: "Kalyar Min",
    email: toSeedGmail("Kalyar Min"), // kalyarmin@gmail.com
    legacyEmail: "kalyar.min.style@gmail.com",
    avatarUrl: "/images/avatar-1.jpg",
  },
  {
    username: "May Thu",
    email: toSeedGmail("May Thu"), // maythu@gmail.com
    legacyEmail: "may.thu.luxury@gmail.com",
    avatarUrl: "/images/avatar-2.jpg",
  },
  {
    username: "Nyan Htoo",
    email: toSeedGmail("Nyan Htoo"), // nyanhtoo@gmail.com
    legacyEmail: "nyan.htoo.edit@gmail.com",
    avatarUrl: "/images/avatar-4.jpg",
  },
];

const FASHION_POSTS = [
  {
    category: "Luxury",
    authorEmail: "maythu@gmail.com",
    title: "Quiet Luxury: Why Double-Faced Cashmere Defines Winter Tailoring",
    readTime: 4,
    createdAt: new Date("2026-12-01T14:20:00+06:30"),
    content:
      "True luxury whispers through fabric weight and clean seamwork rather than loud logos. Double-faced cashmere coats drape effortlessly over silk separates, offering warmth without bulk.\n\nWhen investing in an heirloom coat, look for hand-finished lapels, horn buttons, and neutral blush or camel undertones that remain timeless across decades.",
  },
  {
    category: "Luxury",
    authorEmail: "sulin@gmail.com",
    title: "Inside the Modern Atelier: Craftsmanship Behind Structured Leather Bags",
    readTime: 5,
    createdAt: new Date("2026-11-29T10:15:00+06:30"),
    content:
      "Every structured leather handbag begins with full-grain calfskin selected for uniform grain and natural sheen. Skilled artisans saddle-stitch each edge by hand so the silhouette holds its architecture for years.\n\nPair an ivory top-handle bag with soft monochrome tailoring to anchor evening and daytime ensembles alike.",
  },
  {
    category: "Streetwear",
    authorEmail: "kalyarmin@gmail.com",
    title: "Oversized Blazers & Wide-Leg Trousers: Street Style's Sharpest Uniform",
    readTime: 3,
    createdAt: new Date("2026-12-01T11:45:00+06:30"),
    content:
      "Streetwear has matured into relaxed tailoring. Pairing an oversized dusty-rose blazer with fluid cream trousers creates effortless movement from coffee runs to gallery openings.\n\nFinish the look with minimal leather sneakers and dark acetate sunglasses for balanced contrast.",
  },
  {
    category: "Streetwear",
    authorEmail: "nyanhtoo@gmail.com",
    title: "Chunky Soles vs. Retro Low-Tops: What City Streets Are Wearing Now",
    readTime: 2,
    createdAt: new Date("2026-11-28T16:30:00+06:30"),
    content:
      "Sneaker rotation this season leans toward slimmer suede low-tops in muted rose, bone, and charcoal tones. Unlike bulky silhouettes of past years, streamlined soles pair cleanly with tailored denim and trench coats.",
  },
  {
    category: "Haute Couture",
    authorEmail: "sulin@gmail.com",
    title: "Sculpted Organza & Hand-Pleated Gowns from Paris Couture Week",
    readTime: 6,
    createdAt: new Date("2026-11-30T19:05:00+06:30"),
    content:
      "This season's couture salons celebrated lightness and movement. Layers of silk organza were micro-pleated over hundreds of atelier hours to catch studio light like water.\n\nRather than heavy embellishment, designers focused on architectural volume at the shoulder and fluid bias-cut skirts.",
  },
  {
    category: "Haute Couture",
    authorEmail: "maythu@gmail.com",
    title: "The Art of Couture Embroidery: Delicate Pearls and Metallic Thread",
    readTime: 4,
    createdAt: new Date("2026-11-27T09:40:00+06:30"),
    content:
      "Behind every couture bodice lies meticulous tambour beading. Tiny freshwater pearls and fine gold threads are stitched onto sheer tulle to create botanical motifs that move naturally with the wearer.",
  },
  {
    category: "Minimalist",
    authorEmail: "nyanhtoo@gmail.com",
    title: "12-Piece Blush & Ivory Capsule Wardrobe for Effortless Mornings",
    readTime: 4,
    createdAt: new Date("2026-12-01T08:50:00+06:30"),
    content:
      "A thoughtful capsule wardrobe removes decision fatigue without sacrificing personal style. Start with three crisp poplin shirts, two tailored trousers, a pleated midi skirt, and a blush wool trench.\n\nWhen every piece shares a cohesive palette, getting dressed takes less than two minutes.",
  },
  {
    category: "Minimalist",
    authorEmail: "kalyarmin@gmail.com",
    title: "Tone-on-Tone Dressing: Mastering Soft Rose, Cream, and Sand",
    readTime: 3,
    createdAt: new Date("2026-11-26T15:10:00+06:30"),
    content:
      "Wearing a single color family from head to toe looks refined when you vary fabric textures. Combine matte cotton twill, ribbed merino knitwear, and brushed satin in soft blush hues for depth without visual noise.",
  },
  {
    category: "Vintage",
    authorEmail: "sulin@gmail.com",
    title: "Hunting 1990s Silk Slip Dresses & Tailored Trench Coats in Vintage Shops",
    readTime: 5,
    createdAt: new Date("2026-11-30T13:25:00+06:30"),
    content:
      "Late-1990s minimalism remains one of vintage fashion's most sought-after eras. Look inside coat linings for bias-cut silk tags, French seams, and classic storm flaps that modern fast fashion rarely replicates.\n\nA vintage trench slightly oversized at the shoulder layers cleanly over knitwear.",
  },
  {
    category: "Vintage",
    authorEmail: "maythu@gmail.com",
    title: "How to Care for Archival Silk Scarves and Delicate Lace Pieces",
    readTime: 3,
    createdAt: new Date("2026-11-25T17:55:00+06:30"),
    content:
      "Vintage silk and lace reward gentle care. Store folded scarves wrapped in acid-free tissue paper away from direct sunlight, and steam lightly from the reverse side instead of pressing with high heat.",
  },
  {
    category: "Sustainable",
    authorEmail: "nyanhtoo@gmail.com",
    title: "Deadstock Linen & Tencel: Fabrics Shaping Slow Fashion Labels",
    readTime: 4,
    createdAt: new Date("2026-11-29T18:10:00+06:30"),
    content:
      "Independent fashion houses are rescuing surplus deadstock bolts from European mills to craft small-batch collections. Breathable Tencel twill and washed European linen offer drape and longevity while cutting textile waste.",
  },
  {
    category: "Sustainable",
    authorEmail: "kalyarmin@gmail.com",
    title: "Cost-Per-Wear Thinking: Building a Closet You Repair and Keep",
    readTime: 3,
    createdAt: new Date("2026-11-24T12:00:00+06:30"),
    content:
      "Sustainability starts with what we already own. Resoling leather loafers, replacing worn buttons, and choosing natural fibers that age gracefully turn seasonal trends into lifelong staples.",
  },
  {
    category: "Accessories",
    authorEmail: "maythu@gmail.com",
    title: "Pearl Drops, Silk Twillies & Tortoiseshell Frames: Small Details That Elevate",
    readTime: 2,
    createdAt: new Date("2026-11-30T11:15:00+06:30"),
    content:
      "Even the simplest white tee and tailored trousers transform instantly with thoughtful accessories. Tie a printed silk scarf onto your handbag handle or add baroque pearl drops for subtle warmth.",
  },
  {
    category: "Accessories",
    authorEmail: "sulin@gmail.com",
    title: "Woven Totes to Mini Crossbodies: Choosing the Right Bag Proportion",
    readTime: 3,
    createdAt: new Date("2026-11-23T14:35:00+06:30"),
    content:
      "Bag proportion shapes your overall silhouette. Structured mini crossbodies balance relaxed coats, while roomy woven straw and leather totes anchor breezy summer dresses.",
  },
  {
    category: "Runway",
    authorEmail: "kalyarmin@gmail.com",
    title: "Spring/Summer Runway Report: Sheer Layers, Soft Blush & Fluid Draping",
    readTime: 5,
    createdAt: new Date("2026-12-01T17:00:00+06:30"),
    content:
      "Across Milan and Paris runways, designers traded stark neon for romantic blush, petal pink, and warm alabaster. Sheer chiffon overlays danced over crisp tailored shorts and structured bodices.\n\nExpect asymmetric hems and soft waist sashes to lead next season's styling.",
  },
  {
    category: "Runway",
    authorEmail: "nyanhtoo@gmail.com",
    title: "Backstage Beauty & Styling Notes: Effortless Hair and Dewy Skin",
    readTime: 2,
    createdAt: new Date("2026-11-22T20:10:00+06:30"),
    content:
      "Backstage teams kept hair undone and natural—soft low buns secured with satin ribbons—allowing sculptural collars and statement outerwear to take center stage on the runway.",
  },
];

async function main() {
  console.log("Seeding admin account, fashion writers, and category posts...");
  const hashedPassword = await bcrypt.hash(SEED_PASSWORD, 10);

  await prisma.user.upsert({
    where: { email: ADMIN_SEED_ACCOUNT.email },
    update: {
      username: ADMIN_SEED_ACCOUNT.username,
      password: hashedPassword,
      avatarUrl: ADMIN_SEED_ACCOUNT.avatarUrl,
      role: ADMIN_SEED_ACCOUNT.role,
    },
    create: {
      username: ADMIN_SEED_ACCOUNT.username,
      email: ADMIN_SEED_ACCOUNT.email,
      password: hashedPassword,
      avatarUrl: ADMIN_SEED_ACCOUNT.avatarUrl,
      role: ADMIN_SEED_ACCOUNT.role,
    },
  });

  const userMap = new Map();
  for (const writer of FASHION_WRITERS) {
    const targetEmail = toSeedGmail(writer.username);
    const existingNew = await prisma.user.findUnique({ where: { email: targetEmail } });
    const existingLegacy =
      !existingNew && writer.legacyEmail
        ? await prisma.user.findUnique({ where: { email: writer.legacyEmail } })
        : null;

    let user;
    if (existingLegacy) {
      user = await prisma.user.update({
        where: { id: existingLegacy.id },
        data: {
          username: writer.username,
          email: targetEmail,
          password: hashedPassword,
          avatarUrl: writer.avatarUrl,
          isSeeded: true,
        },
      });
    } else {
      user = await prisma.user.upsert({
        where: { email: targetEmail },
        update: {
          username: writer.username,
          password: hashedPassword,
          avatarUrl: writer.avatarUrl,
          isSeeded: true,
        },
        create: {
          username: writer.username,
          email: targetEmail,
          password: hashedPassword,
          avatarUrl: writer.avatarUrl,
          role: "USER",
          isSeeded: true,
        },
      });
    }
    userMap.set(targetEmail, user);
  }

  let createdCount = 0;
  for (const item of FASHION_POSTS) {
    const author = userMap.get(item.authorEmail);
    if (!author) continue;

    const existing = await prisma.post.findFirst({
      where: { title: item.title, authorId: author.id },
      select: { id: true },
    });

    if (!existing) {
      await prisma.post.create({
        data: {
          title: item.title,
          content: item.content,
          category: item.category,
          readTime: item.readTime,
          createdAt: item.createdAt,
          authorId: author.id,
        },
      });
      createdCount += 1;
    }
  }

  for (const name of FASHION_CATEGORIES) {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    await prisma.category.upsert({
      where: { name },
      update: { slug },
      create: { name, slug },
    });
  }

  console.log(`Fashion writers ready: ${userMap.size}, newly created posts: ${createdCount}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
