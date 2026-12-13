function normalizeBasePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    return "/private-admin";
  }
  const trimmed = rawPath.trim();
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const withoutTrailing = withLeading.replace(/\/+$/, "");
  return withoutTrailing || "/private-admin";
}

export const PUBLIC_PORT = Number(process.env.PORT) || 3000;
export const PUBLIC_HOST = process.env.HOST || "localhost";
export const PUBLIC_APP_URL =
  process.env.PUBLIC_APP_URL || `http://${PUBLIC_HOST}:${PUBLIC_PORT}`;

export const ADMIN_PORT = Number(process.env.ADMIN_PORT) || 4000;
export const ADMIN_HOST = process.env.ADMIN_HOST || "127.0.0.1";
export const ADMIN_BASE_PATH = normalizeBasePath(process.env.ADMIN_BASE_PATH);
