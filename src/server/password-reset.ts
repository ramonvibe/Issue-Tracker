import { randomBytes } from "node:crypto"
import { and, count, eq, gt, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import { createSession, hashPassword, tokenHash } from "./auth.ts"
import type { DB } from "./db.ts"
import { AppError } from "./errors.ts"
import { passwordResets, sessions, users } from "./schema.ts"

export type Mail = { to: string; subject: string; text: string }
export type Mailer = (mail: Mail) => Promise<void>

const RESET_TTL_MS = 60 * 60 * 1000
// Caps the emails one address can receive, so the form cannot be used to flood someone's inbox.
const MAX_RESETS_PER_HOUR = 3

export const resetRequestInput = z.object({ email: z.string().trim().toLowerCase().email("Email inválido") })
export const resetInput = z.object({ password: z.string() })

const invalid = () =>
  new AppError(
    410,
    "reset_invalid",
    "Este link expirou ou já foi usado. Peça um novo em “Esqueci minha senha”",
  )

// R48: always answers the same way, whether the email exists or not, and sends in the background so the
// response time does not reveal it either.
export async function requestReset(db: DB, email: string, mailer: Mailer, baseUrl: string) {
  const [user] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(sql`lower(${users.email})`, email))
  if (!user) return
  const [recent] = await db
    .select({ n: count() })
    .from(passwordResets)
    .where(
      and(eq(passwordResets.userId, user.id), gt(passwordResets.createdAt, sql`now() - interval '1 hour'`)),
    )
  if ((recent?.n ?? 0) >= MAX_RESETS_PER_HOUR) return
  const token = randomBytes(32).toString("base64url")
  await db
    .insert(passwordResets)
    .values({ tokenHash: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + RESET_TTL_MS) })
  const link = `${baseUrl.replace(/\/$/, "")}/redefinir/${token}`
  mailer({
    to: user.email,
    subject: "Redefinir sua senha do Motion",
    text:
      `Olá, ${user.name}.\n\n` +
      "Para criar uma nova senha, abra o link abaixo. Ele vale por 1 hora e funciona uma vez.\n\n" +
      `${link}\n\n` +
      "Se você não pediu, ignore este email: sua senha continua a mesma.\n",
  }).catch((error) => console.error("password reset email failed", error))
}

export async function checkReset(db: DB, token: string) {
  const [reset] = await db
    .select()
    .from(passwordResets)
    .where(eq(passwordResets.tokenHash, tokenHash(token)))
  if (!reset || reset.usedAt || reset.expiresAt <= new Date()) throw invalid()
}

// Sets the new password, burns every pending link of that user, ends all their sessions (whoever had the old
// password is out) and returns a fresh session token, all or nothing.
export async function resetPassword(db: DB, token: string, password: string) {
  const passwordHash = await hashPassword(password)
  return db.transaction(async (tx) => {
    const [reset] = await tx
      .select()
      .from(passwordResets)
      .where(eq(passwordResets.tokenHash, tokenHash(token)))
      .for("update")
    if (!reset || reset.usedAt || reset.expiresAt <= new Date()) throw invalid()
    await tx.update(users).set({ passwordHash }).where(eq(users.id, reset.userId))
    await tx
      .update(passwordResets)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResets.userId, reset.userId), isNull(passwordResets.usedAt)))
    await tx.delete(sessions).where(eq(sessions.userId, reset.userId))
    return createSession(tx, reset.userId)
  })
}
