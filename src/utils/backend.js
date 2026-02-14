const DEV_PORTS = new Set(["5173", "4173", "3000", "5174", "4174"]);
const FALLBACK_PORT = String(import.meta.env.VITE_BACKEND_FALLBACK_PORT || "5000");

function inferBackendBase() {
  if (typeof window === "undefined") return "";
  const { protocol, hostname, port } = window.location;
  if (!hostname) return "";
  if (!port) return `${protocol}//${hostname}`;
  if (DEV_PORTS.has(port)) {
    return `${protocol}//${hostname}:${FALLBACK_PORT}`;
  }
  return `${protocol}//${hostname}:${port}`;
}

const BACKEND_BASE = (() => {
  const fromEnv = (import.meta.env.VITE_BACKEND_URL || "").trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  const inferred = inferBackendBase();
  return inferred.replace(/\/+$/, "");
})();

export function buildBackendUrl(path = "") {
  if (!path) return BACKEND_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  if (!BACKEND_BASE) return path;
  if (path.startsWith("/")) return `${BACKEND_BASE}${path}`;
  return `${BACKEND_BASE}/${path}`;
}

export function cacheBust(url = "") {
  if (!url) return url;
  const mark = url.includes("?") ? "&" : "?";
  return `${url}${mark}t=${Date.now()}`;
}

export const hasBackendBase = Boolean(BACKEND_BASE);
export { BACKEND_BASE };
