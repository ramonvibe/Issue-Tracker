import { and, count, desc, eq, isNull } from "drizzle-orm"
import { z } from "zod"
import { nextVersionName } from "../shared/version-name.ts"
import type { DB, Tx } from "./db.ts"
import { AppError, isUniqueViolation } from "./errors.ts"
import { projects, tasks, versions } from "./schema.ts"

const name = z.string().trim().min(1, "Informe o nome da versão").max(30)
export const closeInput = z.object({ name: name.optional() })
export const renameInput = z.object({ name })

const duplicate = (value: string) => new AppError(409, "version_name_taken", `Já existe uma versão ${value}`)

async function lockProject(tx: Tx, projectId: number) {
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
    .for("update")
  if (!project) throw new AppError(404, "not_found", "Projeto não encontrado")
}

async function currentVersion(tx: DB | Tx, projectId: number) {
  const [version] = await tx
    .select()
    .from(versions)
    .where(and(eq(versions.projectId, projectId), isNull(versions.closedAt)))
  if (!version) throw new Error(`project ${projectId} without an open version`)
  return version
}

// Newest first: the Concluído selector lists the current version, then closed ones from the most recent (R18).
export function listVersions(db: DB, projectId: number) {
  return db
    .select({
      id: versions.id,
      name: versions.name,
      openedAt: versions.openedAt,
      closedAt: versions.closedAt,
    })
    .from(versions)
    .where(eq(versions.projectId, projectId))
    .orderBy(desc(versions.openedAt), desc(versions.id))
}

// The popover pre-fills this (R19, R20).
export async function suggestNextName(db: DB, projectId: number) {
  return nextVersionName((await currentVersion(db, projectId)).name)
}

export function closeVersion(db: DB, projectId: number, input: z.infer<typeof closeInput>) {
  return db.transaction(async (tx) => {
    // R22: the same project lock as moves, so a task entering done lands in exactly one version and two
    // concurrent closes produce a single new version.
    await lockProject(tx, projectId)
    const current = await currentVersion(tx, projectId)
    const [done] = await tx
      .select({ n: count() })
      .from(tasks)
      .where(and(eq(tasks.versionId, current.id), eq(tasks.status, "done"), isNull(tasks.archivedAt)))
    if (!done?.n)
      throw new AppError(422, "version_empty", `Conclua ao menos uma task antes de fechar ${current.name}`) // R21
    const next = input.name ?? nextVersionName(current.name) // R20
    await tx.update(versions).set({ closedAt: new Date() }).where(eq(versions.id, current.id))
    try {
      const [opened] = await tx.insert(versions).values({ projectId, name: next }).returning()
      return { closed: { ...current, closedAt: new Date() }, opened: opened as typeof versions.$inferSelect }
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicate(next)
      throw e
    }
  })
}

// R20a: only the open version can be renamed; closed ones are history.
export function renameVersion(
  db: DB,
  projectId: number,
  versionId: number,
  input: z.infer<typeof renameInput>,
) {
  return db.transaction(async (tx) => {
    const [version] = await tx
      .select()
      .from(versions)
      .where(and(eq(versions.id, versionId), eq(versions.projectId, projectId)))
      .for("update")
    if (!version) throw new AppError(404, "not_found", "Versão não encontrada")
    if (version.closedAt)
      throw new AppError(409, "version_closed", "Versões fechadas não podem ser renomeadas")
    try {
      const [renamed] = await tx
        .update(versions)
        .set({ name: input.name })
        .where(eq(versions.id, versionId))
        .returning()
      return renamed as typeof versions.$inferSelect
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicate(input.name)
      throw e
    }
  })
}
