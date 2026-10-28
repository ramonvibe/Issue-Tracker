import { randomBytes } from "node:crypto"
import { eq, sql } from "drizzle-orm"
import type { z } from "zod"
import { createSession, insertUser, setupInput, tokenHash } from "./auth.ts"
import type { DB } from "./db.ts"
import { AppError } from "./errors.ts"
import { invites, users } from "./schema.ts"

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const invalid = () =>
  new AppError(
    410,
    "invite_invalid",
    "Este convite expirou ou já foi usado. Peça um novo link a um administrador",
  )

// R34: 7 days, single use. Only the hash is stored.
export async function createInvite(db: DB, createdBy: number) {
  const token = randomBytes(32).toString("base64url")
  await db
    .insert(invites)
    .values({ tokenHash: tokenHash(token), createdBy, expiresAt: new Date(Date.now() + INVITE_TTL_MS) })
  return token
}

export async function checkInvite(db: DB, token: string) {
  const [invite] = await db
    .select()
    .from(invites)
    .where(eq(invites.tokenHash, tokenHash(token)))
  if (!invite || invite.usedAt || invite.expiresAt <= new Date()) throw invalid()
}

// Creates the member, burns the invite and returns a session token, all or nothing.
export function acceptInvite(db: DB, token: string, input: z.infer<typeof setupInput>) {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(invites)
      .where(eq(invites.tokenHash, tokenHash(token)))
      .for("update")
    if (!invite || invite.usedAt || invite.expiresAt <= new Date()) throw invalid()
    // Checked up front: a unique violation would abort the transaction and hide the real message.
    const [dup] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, input.email))
    if (dup) throw new AppError(409, "email_taken", "Já existe um usuário com esse email")
    const user = await insertUser(tx, { ...input, role: "member" })
    await tx.update(invites).set({ usedAt: new Date() }).where(eq(invites.tokenHash, invite.tokenHash))
    return createSession(tx, user.id)
  })
}
