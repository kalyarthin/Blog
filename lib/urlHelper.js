import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const DEFAULT_FALLBACK_IMAGE = "/images/featured-luxury.jpg";

function normalizeBaseUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, ""));
    }
  } catch {
    return "";
  }
  return "";
}

function sanitizeHeaderHost(raw) {
  if (typeof raw !== "string") return "";
  const first = raw.split(",")[0].trim();
  return /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(first) ? first : "";
}

function sanitizeHeaderProto(raw) {
  if (typeof raw !== "string") return "";
  const first = raw.split(",")[0].trim().toLowerCase();
  return first === "https" || first === "http" ? first : "";
}

/**
 * Resolves the canonical public base URL for Open Graph, canonical links, and OAuth callbacks.
 * Prefers explicit APP_URL / PUBLIC_APP_URL env vars, then reverse-proxy headers, then request host.
 */
export function resolvePublicBaseUrl(req) {
  const configured =
    normalizeBaseUrl(process.env.APP_URL) ||
    normalizeBaseUrl(process.env.PUBLIC_APP_URL);
  if (configured) {
    return configured;
  }

  if (req) {
    const forwardedProto = sanitizeHeaderProto(req.get?.("x-forwarded-proto"));
    const forwardedHost = sanitizeHeaderHost(req.get?.("x-forwarded-host"));
    const host = forwardedHost || sanitizeHeaderHost(req.get?.("host")) || "localhost:3000";
    const proto = forwardedProto || (req.protocol === "https" ? "https" : "http");
    return `${proto}://${host}`;
  }

  return "http://localhost:3000";
}

function publicFileExists(webPath) {
  if (typeof webPath !== "string" || !webPath.startsWith("/")) return false;
  const cleanWebPath = webPath.split("?")[0].split("#")[0];
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanWebPath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return false;
  try {
    return fs.statSync(resolved).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolves a valid absolute public image URL for Open Graph (og:image / twitter:image).
 * Rejects data: URIs and missing local paths, falling back to a verified public image asset.
 */
export function resolvePublicImageUrl(rawImg, baseUrl, fallbackPath = DEFAULT_FALLBACK_IMAGE) {
  const cleanBase = normalizeBaseUrl(baseUrl) || "http://localhost:3000";
  const safeFallback = publicFileExists(fallbackPath) ? fallbackPath : DEFAULT_FALLBACK_IMAGE;

  if (typeof rawImg === "string") {
    const trimmed = rawImg.trim();
    if (trimmed && !/^data:/i.test(trimmed)) {
      if (/^https?:\/\//i.test(trimmed)) {
        try {
          const parsed = new URL(trimmed);
          return parsed.toString();
        } catch {
          // Fall through to fallback
        }
      } else {
        const localPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
        if (publicFileExists(localPath)) {
          return `${cleanBase}${localPath}`;
        }
      }
    }
  }

  return `${cleanBase}${safeFallback}`;
}
