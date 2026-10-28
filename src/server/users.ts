import { asc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import type { DB } from "./db.ts"
import { AppError, isUniqueViolation } from "./errors.ts"
import { users } from "./schema.ts"

export const listUsers = (db: DB) =>
  db
    .select({ id: users.id, name: users.name, handle: users.handle })
    .from(users)
    .orderBy(asc(sql`lower(${users.name})`), asc(users.id))

export const profileInput = z.object({
  name: z.string().trim().min(1, "Informe o nome").max(120).optional(),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{2,30}$/, "Use de 2 a 30 letras minúsculas, números, ponto, hífen ou sublinhado")
    .optional(),
})

export async function updateProfile(db: DB, id: number, input: z.infer<typeof profileInput>) {
  if (input.name === undefined && input.handle === undefined) return
  try {
    await db.update(users).set(input).where(eq(users.id, id))
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, "handle_taken", `O @${input.handle} já está em uso`)
    throw error
  }
}
