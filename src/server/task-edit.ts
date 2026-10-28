import { and, desc, eq, isNotNull, isNull, min } from "drizzle-orm"
import { generateKeyBetween } from "fractional-indexing"
import { z } from "zod"
import type { DB } from "./db.ts"
import { AppError } from "./errors.ts"
import { PRIORITIES, tasks, users } from "./schema.ts"
import { getTask, tagsSchema } from "./tasks.ts"

// R5 R9: every field is optional; `null` clears one. Blank description counts as cleared.
export const patchInput = z.object({
  title: z.string().trim().min(1, "Informe o título").max(240).optional(),
  description: z.string().max(10_000).nullable().optional(),
  priority: z.enum(PRIORITIES, "Prioridade inválida").nullable().optional(),
  dueDate: z.iso.date("Data inválida").nullable().optional(),
  assigneeId: z.int().positive().nullable().optional(),
  tags: tagsSchema.optional(), // R42
})

const notFound = () => new AppError(404, "not_found", "Task não encontrada")
const where = (projectId: number, number: number) =>
  and(eq(tasks.projectId, projectId), eq(tasks.number, number))

export async function updateTask(
  db: DB,
  projectId: number,
  number: number,
  input: z.infer<typeof patchInput>,
) {
  if (input.assigneeId) {
    const [person] = await db.select({ id: users.id }).from(users).where(eq(users.id, input.assigneeId))
    if (!person) throw new AppError(422, "validation", "Pessoa não encontrada")
  }
  const { description, ...rest } = input
  const [row] = await db
    .update(tasks)
    .set({
      ...rest,
      ...(description !== undefined && { description: description?.trim() ? description : null }),
      updatedAt: new Date(),
    })
    .where(where(projectId, number))
    .returning({ number: tasks.number })
  if (!row) throw notFound()
  return getTask(db, projectId, number)
}

// R36–R38: burying, resurrecting and deleting are NOT column changes, so none of them writes a
// task_transitions row (R12) and metrics keep reading the same history. Status and version stay as they were.
export async function archiveTask(db: DB, projectId: number, number: number) {
  const [row] = await db
    .update(tasks)
    .set({ archivedAt: new Date() })
    .where(where(projectId, number))
    .returning({ number: tasks.number })
  if (!row) throw notFound()
}

// Back to the column the task was in, on top of it.
export function restoreTask(db: DB, projectId: number, number: number) {
  return db.transaction(async (tx) => {
    const [task] = await tx.select().from(tasks).where(where(projectId, number)).for("update")
    if (!task) throw notFound()
    if (task.archivedAt === null) return
    const [top] = await tx
      .select({ position: min(tasks.position) })
      .from(tasks)
      .where(and(eq(tasks.projectId, projectId), eq(tasks.status, task.status), isNull(tasks.archivedAt)))
    await tx
      .update(tasks)
      .set({ archivedAt: null, position: generateKeyBetween(null, top?.position ?? null) })
      .where(eq(tasks.id, task.id))
  })
}

// Hard delete, only from the graveyard. Transitions and ghosts go away by ON DELETE CASCADE.
export async function deleteTask(db: DB, projectId: number, number: number) {
  const [row] = await db
    .delete(tasks)
    .where(and(where(projectId, number), isNotNull(tasks.archivedAt)))
    .returning({ number: tasks.number })
  if (row) return
  const [exists] = await db.select({ id: tasks.id }).from(tasks).where(where(projectId, number))
  if (!exists) throw notFound()
  throw new AppError(409, "not_archived", "Enterre a task antes de excluir")
}

export const graveyard = (db: DB, projectId: number) =>
  db
    .select({
      number: tasks.number,
      title: tasks.title,
      status: tasks.status,
      tags: tasks.tags,
      archivedAt: tasks.archivedAt,
    })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNotNull(tasks.archivedAt)))
    .orderBy(desc(tasks.archivedAt), desc(tasks.id))
