import { asc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import type { DB } from "./db.ts"
import { AppError, isUniqueViolation } from "./errors.ts"
import { users } from "./schema.ts"

// R47: the photo's version, or null without a photo. The web client builds /api/users/:id/avatar?v=<version>.
export const avatarColumn = sql<
  number | null
>`case when ${users.avatarType} is null then null else ${users.avatarVersion} end`

export const listUsers = (db: DB) =>
  db
    .select({ id: users.id, name: users.name, handle: users.handle, avatar: avatarColumn })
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

// R47: GIFs included. 5 MB fits a short animated GIF; the client checks too, so this is the backstop.
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

// The type comes from the file's magic bytes, never from the client's Content-Type, so nothing but these
// four raster formats is ever served back (SVG could carry script).
export function avatarType(bytes: Uint8Array) {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png"
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg"
  if (starts(0x47, 0x49, 0x46, 0x38)) return "image/gif"
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP")
    return "image/webp"
  return null
}

export async function setAvatar(db: DB, id: number, bytes: Uint8Array) {
  if (bytes.length > AVATAR_MAX_BYTES) throw new AppError(413, "avatar_too_large", "A foto deve ter até 5 MB")
  const type = avatarType(bytes)
  if (!type) throw new AppError(422, "avatar_type", "Use uma imagem PNG, JPEG, GIF ou WebP")
  await db
    .update(users)
    .set({ avatar: Buffer.from(bytes), avatarType: type, avatarVersion: sql`${users.avatarVersion} + 1` })
    .where(eq(users.id, id))
}

export async function removeAvatar(db: DB, id: number) {
  await db
    .update(users)
    .set({ avatar: null, avatarType: null, avatarVersion: sql`${users.avatarVersion} + 1` })
    .where(eq(users.id, id))
}

export async function getAvatar(db: DB, id: number) {
  const [row] = await db
    .select({ data: users.avatar, type: users.avatarType })
    .from(users)
    .where(eq(users.id, id))
  if (!row?.data || !row.type) throw new AppError(404, "not_found", "Sem foto")
  return { data: row.data, type: row.type }
}
