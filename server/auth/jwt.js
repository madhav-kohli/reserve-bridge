import crypto from "crypto";
import jwt from "jsonwebtoken";
import { AppError } from "../errors.js";
const JWT_SECRET = process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16 ? process.env.JWT_SECRET.trim() : crypto.randomBytes(32).toString("hex");
const JWT_EXPIRES_IN = "8h";
const JWT_ISSUER = "reservebridge-api";
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expectedBuf = Buffer.from(keyHex, "hex");
  const actualBuf = crypto.scryptSync(password, salt, expectedBuf.length);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
function toSafeUser(user) {
  const restaurantIds = Array.isArray(user.restaurantIds) ? user.restaurantIds : user.restaurantId ? [user.restaurantId] : [];
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    restaurantId: user.restaurantId ?? restaurantIds[0] ?? null,
    restaurantIds,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}
function signAuthToken(user) {
  const restaurantIds = Array.isArray(user.restaurantIds) ? user.restaurantIds : user.restaurantId ? [user.restaurantId] : [];
  const payload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    restaurantId: user.restaurantId ?? restaurantIds[0] ?? null,
    restaurantIds
  };
  const token = jwt.sign(payload, JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: JWT_EXPIRES_IN,
    issuer: JWT_ISSUER
  });
  return { token, expiresIn: JWT_EXPIRES_IN };
}
function verifyAuthToken(token) {
  const decoded = jwt.verify(token, JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: JWT_ISSUER
  });
  if (!decoded || typeof decoded === "string" || typeof decoded.sub !== "string") {
    throw new AppError(401, "INVALID_TOKEN", "Invalid authentication token.");
  }
  return decoded;
}
function requireAuth(req, _res, next) {
  const header = req.header("Authorization") || "";
  if (!header.startsWith("Bearer ")) {
    return next(
      new AppError(401, "AUTH_REQUIRED", "Sign in to receive a Bearer JWT token for this action.")
    );
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    return next(new AppError(401, "AUTH_REQUIRED", "Missing Bearer token."));
  }
  try {
    req.user = verifyAuthToken(token);
    return next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(new AppError(401, "TOKEN_EXPIRED", "Session token expired. Please sign in again."));
    }
    return next(new AppError(401, "INVALID_TOKEN", "Invalid or tampered JWT token."));
  }
}
function requireRoles(...allowed) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, "AUTH_REQUIRED", "Authentication required."));
    }
    if (!allowed.includes(req.user.role)) {
      return next(
        new AppError(403, "FORBIDDEN", `Role ${req.user.role} is not permitted for this action.`)
      );
    }
    return next();
  };
}
function assertRestaurantAccess(req, targetRestaurantId) {
  if (!req.user) {
    throw new AppError(401, "AUTH_REQUIRED", "Please sign in first.");
  }
  const ownedIds = Array.isArray(req.user.restaurantIds) ? req.user.restaurantIds : [];
  if (!ownedIds.includes(targetRestaurantId)) {
    throw new AppError(
      403,
      "RESTAURANT_ACCESS_DENIED",
      "Your account can only view and manage its own restaurants."
    );
  }
}
function resolveOwnerRestaurantId(req, requestedId) {
  if (!req.user) {
    throw new AppError(401, "AUTH_REQUIRED", "Please sign in first.");
  }
  const ownedIds = Array.isArray(req.user.restaurantIds) ? req.user.restaurantIds : [];
  const trimmed = typeof requestedId === "string" ? requestedId.trim() : "";
  const target = trimmed || ownedIds[0] || "";
  if (!target) {
    throw new AppError(400, "NO_RESTAURANT", "Please add your restaurant first.");
  }
  assertRestaurantAccess(req, target);
  return target;
}
export {
  assertRestaurantAccess,
  hashPassword,
  requireAuth,
  requireRoles,
  resolveOwnerRestaurantId,
  signAuthToken,
  toSafeUser,
  verifyAuthToken,
  verifyPassword
};
