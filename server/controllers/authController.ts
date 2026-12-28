import crypto from 'crypto';
import type { Request, Response } from 'express';
import { hashPassword, signAuthToken, toSafeUser, verifyPassword } from '../auth/jwt.ts';
import { getDb } from '../db/index.ts';
import type { User } from '../db/types.ts';
import { AppError, ConflictError } from '../errors.ts';
import { loginSchema, parseSafe, registerSchema } from '../validation.ts';

export async function getAuthStatus(_req: Request, res: Response) {
  const db = getDb();
  const userCount = await db.readOnly((tx) => tx.countUsers());
  res.json({ hasUsers: userCount > 0, userCount });
}

export async function register(req: Request, res: Response) {
  const body = parseSafe(registerSchema, req.body);
  const db = getDb();

  const { result: safeUser, txId } = await db.runInTransaction('auth.register', async (tx) => {
    const existing = await tx.findUserByEmail(body.email);
    if (existing) {
      throw new ConflictError('An account with this email already exists.', 'DUPLICATE_EMAIL');
    }

    const nowIso = new Date().toISOString();
    const newUser: User = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      name: body.name,
      email: body.email.toLowerCase(),
      role: 'ADMIN',
      restaurantId: null,
      restaurantIds: [],
      passwordHash: hashPassword(body.password),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const inserted = await tx.insertUser(newUser);
    await tx.insertAuditLog({
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      txId: tx.txId,
      attempt: tx.attempt,
      action: 'OWNER_ACCOUNT_CREATED',
      entityType: 'Restaurant',
      entityId: inserted.id,
      actor: inserted.email,
      isolationLevel: tx.isolationLevel,
      beforeState: null,
      afterState: { email: inserted.email, role: inserted.role, restaurantIds: [] },
      metadata: {},
      createdAt: nowIso,
    });
    return toSafeUser(inserted);
  });

  const { token, expiresIn } = signAuthToken(safeUser);
  res.status(201).json({ token, expiresIn, user: safeUser, txId });
}

export async function login(req: Request, res: Response) {
  const body = parseSafe(loginSchema, req.body);
  const db = getDb();
  const user = await db.readOnly((tx) => tx.findUserByEmail(body.email));
  if (!user || !verifyPassword(body.password, user.passwordHash)) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  const safeUser = toSafeUser(user);
  const { token, expiresIn } = signAuthToken(safeUser);
  res.json({ token, expiresIn, user: safeUser });
}

export async function getMe(req: Request, res: Response) {
  const db = getDb();
  const user = await db.readOnly((tx) => tx.findUserById(req.user!.sub));
  if (!user) throw new AppError(401, 'INVALID_TOKEN', 'Account no longer exists.');
  const safeUser = toSafeUser(user);
  const restaurants = await db.readOnly((tx) => tx.listRestaurantsByIds(safeUser.restaurantIds));
  res.json({
    user: safeUser,
    restaurants,
    restaurant: restaurants[0] || null,
    tokenClaims: {
      sub: req.user!.sub,
      role: req.user!.role,
      restaurantId: req.user!.restaurantId,
      restaurantIds: req.user!.restaurantIds,
      iss: req.user!.iss,
      iat: req.user!.iat,
      exp: req.user!.exp,
    },
  });
}
