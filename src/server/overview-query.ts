import { and, eq, isNull } from "drizzle-orm"
import type { DB } from "./db.ts"
import { overview } from "./metrics.ts"
import { projects, tasks, taskTransitions } from "./schema.ts"

// R44: the general dashboard over every project; `assigneeId` narrows it to "Minhas tasks".
// shortcut: loads all live tasks and their history per request; aggregate in SQL if this gets slow.
export async function overviewMetrics(db: DB, assigneeId?: number, now = new Date()) {
  const mine = assigneeId === undefined ? undefined : eq(tasks.assigneeId, assigneeId)
  const [projectRows, taskRows, transitions] = await Promise.all([
    db.select({ id: projects.id, name: projects.name }).from(projects),
    db
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        number: tasks.number,
        title: tasks.title,
        status: tasks.status,
        versionId: tasks.versionId,
        assigneeId: tasks.assigneeId,
      })
      .from(tasks)
      .where(and(isNull(tasks.archivedAt), mine)),
    db
      .select({
        taskId: taskTransitions.taskId,
        from: taskTransitions.fromStatus,
        to: taskTransitions.toStatus,
        at: taskTransitions.at,
      })
      .from(taskTransitions)
      .innerJoin(tasks, eq(tasks.id, taskTransitions.taskId))
      .where(and(isNull(tasks.archivedAt), mine)),
  ])
  const withTasks = new Set(taskRows.map((t) => t.projectId))
  return overview({
    // Minhas: only the projects where I have something.
    projects: assigneeId === undefined ? projectRows : projectRows.filter((p) => withTasks.has(p.id)),
    tasks: taskRows.map((t) => ({ ...t, archived: false })),
    transitions,
    now,
  })
}
