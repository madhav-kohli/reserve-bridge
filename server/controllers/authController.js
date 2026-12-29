import crypto from "crypto";
import { hashPassword, signAuthToken, toSafeUser, verifyPassword } from "../auth/jwt.js";
import { getDb } from "../db/index.js";
import { AppError, ConflictError } from "../errors.js";
import { loginSchema, parseSafe, registerSchema } from "../validation.js";
async function getAuthStatus(_req, res) {
  const db = getDb();
  const userCount = await db.readOnly((tx) => tx.countUsers());
  res.json({ hasUsers: userCount > 0, userCount });
}
async function register(req, res) {
  const body = parseSafe(registerSchema, req.body);
  const db = getDb();
  const { result: safeUser, txId } = await db.runInTransaction("auth.register", async (tx) => {
    const existing = await tx.findUserByEmail(body.email);
    if (existing) {
      throw new ConflictError("An account with this email already exists.", "DUPLICATE_EMAIL");
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const newUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      name: body.name,
      email: body.email.toLowerCase(),
      role: "ADMIN",
      restaurantId: null,
      restaurantIds: [],
      passwordHash: hashPassword(body.password),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const inserted = await tx.insertUser(newUser);
    await tx.insertAuditLog({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      attempt: tx.attempt,
      action: "OWNER_ACCOUNT_CREATED",
      entityType: "Restaurant",
      entityId: inserted.id,
      actor: inserted.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: { email: inserted.email, role: inserted.role, restaurantIds: [] },
      metadata: {},
      createdAt: nowIso
    });
    return toSafeUser(inserted);
  });
  const { token, expiresIn } = signAuthToken(safeUser);
  res.status(201).json({ token, expiresIn, user: safeUser, txId });
}
async function login(req, res) {
  const body = parseSafe(loginSchema, req.body);
  const db = getDb();
  const user = await db.readOnly((tx) => tx.findUserByEmail(body.email));
  if (!user || !verifyPassword(body.password, user.passwordHash)) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }
  const safeUser = toSafeUser(user);
  const { token, expiresIn } = signAuthToken(safeUser);
  res.json({ token, expiresIn, user: safeUser });
}
async function getMe(req, res) {
  const db = getDb();
  const user = await db.readOnly((tx) => tx.findUserById(req.user.sub));
  if (!user) throw new AppError(401, "INVALID_TOKEN", "Account no longer exists.");
  const safeUser = toSafeUser(user);
  const restaurants = await db.readOnly((tx) => tx.listRestaurantsByIds(safeUser.restaurantIds));
  res.json({
    user: safeUser,
    restaurants,
    restaurant: restaurants[0] || null,
    tokenClaims: {
      sub: req.user.sub,
      role: req.user.role,
      restaurantId: req.user.restaurantId,
      restaurantIds: req.user.restaurantIds,
      iss: req.user.iss,
      iat: req.user.iat,
      exp: req.user.exp
    }
  });
}
export {
  getAuthStatus,
  getMe,
  login,
  register
};
