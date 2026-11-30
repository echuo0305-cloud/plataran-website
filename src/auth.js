import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "plataran_staff";
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function signature(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function credentialsMatch(username, password, expectedUsername, expectedPassword) {
  return safeEqual(username ?? "", expectedUsername) && safeEqual(password ?? "", expectedPassword);
}

export function setStaffCookie(res, secret, secure) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = String(expiresAt);
  res.cookie(COOKIE_NAME, `${payload}.${signature(payload, secret)}`, {
    httpOnly: true, sameSite: "strict", secure, path: "/", maxAge: SESSION_TTL_SECONDS * 1000
  });
}

export function clearStaffCookie(res, secure) {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: "strict", secure, path: "/" });
}

export function hasStaffSession(req, secret) {
  const cookie = (req.headers.cookie ?? "").split(/;\s*/).find(value => value.startsWith(`${COOKIE_NAME}=`));
  const token = cookie ? cookie.slice(COOKIE_NAME.length + 1) : "";
  const separator = token.indexOf(".");
  if (separator < 1) return false;
  const payload = token.slice(0, separator);
  const supplied = token.slice(separator + 1);
  const expiresAt = Number(payload);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return false;
  return safeEqual(supplied, signature(payload, secret));
}
