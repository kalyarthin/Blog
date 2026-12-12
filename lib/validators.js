import dns from "dns/promises";
import net from "net";

const IMAGE_EXT_REGEX = /\.(jpe?g|png|gif|webp|avif|svg)(\?.*)?$/i;
const MAX_HTML_PREVIEW_BYTES = 256 * 1024;
const KNOWN_IMAGE_CDN_HOSTS = new Set([
  "images.unsplash.com",
  "cdn.pixabay.com",
  "images.pexels.com",
  "i.imgur.com",
  "upload.wikimedia.org",
]);

function isPrivateOrBlockedIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")) {
      return true;
    }
    if (lower.startsWith("::ffff:")) {
      return isPrivateOrBlockedIp(lower.slice(7));
    }
  }
  return false;
}

async function isSafePublicHost(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return false;
  }
  if (net.isIP(lower)) {
    return !isPrivateOrBlockedIp(lower);
  }
  try {
    const records = await dns.lookup(lower, { all: true });
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrBlockedIp(rec.address));
  } catch {
    return false;
  }
}

export function parseImageUrl(rawUrl) {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return { ok: true, value: null };

  // Support local app asset paths (e.g. /images/featured-luxury.jpg)
  if (/^\/images\/[a-z0-9._-]+$/i.test(trimmed)) {
    return { ok: true, value: trimmed };
  }

  // Support base64 data:image/... URLs (uploaded files or copied image data)
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) {
    const MAX_DATA_URL_LENGTH = 2 * 1024 * 1024; // ~1.5 MB decoded image
    if (trimmed.length > MAX_DATA_URL_LENGTH) {
      return {
        ok: false,
        error: "Uploaded image is too large (max ~1.5 MB). Please choose a smaller image.",
        value: "",
      };
    }
    return { ok: true, value: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        ok: false,
        error: "Image URL must start with http://, https://, or be a valid image data URL.",
        value: trimmed,
      };
    }

    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    const isBlockedSourcePage =
      (host === "unsplash.com" && path.startsWith("/photos/")) ||
      ((host === "www.pexels.com" || host === "pexels.com") && path.startsWith("/photo/")) ||
      ((host === "pixabay.com" || host === "www.pixabay.com") &&
        (path.startsWith("/photos/") || path.startsWith("/images/download/")));

    if (isBlockedSourcePage) {
      return {
        ok: false,
        error:
          "This website blocks direct link embedding for webpage/download links. Please download the photo and use Upload Photo, or copy a direct image link (e.g. images.unsplash.com / cdn.pixabay.com).",
        value: trimmed,
      };
    }

    return { ok: true, value: trimmed };
  } catch {
    return {
      ok: false,
      error: "Please enter a valid website image URL (starting with http:// or https://).",
      value: trimmed,
    };
  }
}

/**
 * Resolve direct image URLs or extract og:image from public HTML pages (never bypassing 401/403 gates).
 */
export async function resolveImageInput(rawUrl) {
  const baseCheck = parseImageUrl(rawUrl);
  if (!baseCheck.ok || !baseCheck.value) {
    return baseCheck;
  }

  const candidate = baseCheck.value;
  if (candidate.startsWith("/images/") || candidate.startsWith("data:image/")) {
    return baseCheck;
  }

  const parsed = new URL(candidate);
  const host = parsed.hostname.toLowerCase();
  if (KNOWN_IMAGE_CDN_HOSTS.has(host) || IMAGE_EXT_REGEX.test(parsed.pathname)) {
    return baseCheck;
  }

  // SSRF protection: block loopback, private, and cloud metadata addresses before server-side fetch
  if (!(await isSafePublicHost(host))) {
    return {
      ok: false,
      error: "Private or local network URLs are not allowed. Please use a public image URL or Upload Photo.",
      value: candidate,
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(candidate, {
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.url) {
      const finalHost = new URL(res.url).hostname.toLowerCase();
      if (!(await isSafePublicHost(finalHost))) {
        return {
          ok: false,
          error: "Redirected to a restricted address. Please use a public image URL or Upload Photo.",
          value: candidate,
        };
      }
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error:
          "This website restricts external embedding (HTTP " +
          res.status +
          "). Please download the image and use Upload Photo, or paste a direct image URL.",
        value: candidate,
      };
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (res.ok && contentType.startsWith("image/")) {
      return { ok: true, value: res.url || candidate };
    }

    if (res.ok && contentType.includes("text/html")) {
      const html = (await res.text()).slice(0, MAX_HTML_PREVIEW_BYTES);
      const match =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
        html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
      if (match && match[1]) {
        const resolved = new URL(match[1], res.url || candidate).toString();
        return { ok: true, value: resolved };
      }
      return {
        ok: false,
        error:
          "That link points to a webpage with no embeddable image. Please copy the direct image address or use Upload Photo.",
        value: candidate,
      };
    }
  } catch {
    // Network timeout or unreachable: allow client URL as-is so offline/local URLs aren't blocked
  }

  return baseCheck;
}
