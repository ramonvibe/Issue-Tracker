import { and, asc, eq, isNull } from "drizzle-orm"
import { z } from "zod"
import type { DB } from "./db.ts"
import { AppError } from "./errors.ts"
import { metrics } from "./metrics.ts"
import { projects, taskGhosts, tasks, taskTransitions, versions } from "./schema.ts"

// URL filters (R29): `v` = version id | "all" (default: the current version), `p` = user id | "none" | "all".
const idOr = <T extends string>(...words: [T, ...T[]]) =>
  z.union([z.enum(words), z.coerce.number().int().positive()])
export const metricsQuery = z.object({ v: idOr("all").optional(), p: idOr("all", "none").default("all") })

// shortcut: loads the project's whole history per request; fine for thousands of tasks, aggregate in SQL beyond that.
export async function projectMetrics(
  db: DB,
  projectId: number,
  query: z.infer<typeof metricsQuery>,
  now = new Date(),
) {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId))
  if (!project) throw new AppError(404, "not_found", "Projeto não encontrado")
  const [allVersions, taskRows, transitions, ghosts] = await Promise.all([
    db
      .select({ id: versions.id, name: versions.name, closedAt: versions.closedAt })
      .from(versions)
      .where(eq(versions.projectId, projectId))
      .orderBy(asc(versions.openedAt), asc(versions.id)),
    db
      .select({
        id: tasks.id,
        status: tasks.status,
        versionId: tasks.versionId,
        assigneeId: tasks.assigneeId,
        archivedAt: tasks.archivedAt,
      })
      .from(tasks)
      .where(eq(tasks.projectId, projectId)),
    db
      .select({
        taskId: taskTransitions.taskId,
        from: taskTransitions.fromStatus,
        to: taskTransitions.toStatus,
        at: taskTransitions.at,
      })
      .from(taskTransitions)
      .innerJoin(tasks, eq(tasks.id, taskTransitions.taskId))
      .where(and(eq(tasks.projectId, projectId), isNull(tasks.archivedAt))),
    db
      .select({
        taskId: taskGhosts.taskId,
        versionId: taskGhosts.versionId,
        completedAt: taskGhosts.completedAt,
      })
      .from(taskGhosts)
      .innerJoin(tasks, eq(tasks.id, taskGhosts.taskId))
      .where(eq(tasks.projectId, projectId)),
  ])
  const current = allVersions.find((v) => v.closedAt === null)
  const version = query.v ?? current?.id ?? "all"
  if (typeof version === "number" && !allVersions.some((v) => v.id === version))
    throw new AppError(404, "not_found", "Versão não encontrada")
  const result = metrics({
    tasks: taskRows.map(({ archivedAt, ...t }) => ({ ...t, archived: archivedAt !== null })),
    transitions,
    ghosts,
    versions: allVersions,
    filters: { version, person: query.p, ghosts: project.ghostsInMetrics },
    now,
  })
  return {
    ...result,
    filters: { version, person: query.p },
    ghostsInMetrics: project.ghostsInMetrics,
    versions: allVersions.map((v) => ({ id: v.id, name: v.name, current: v.closedAt === null })),
  }
}
