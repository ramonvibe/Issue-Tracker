import { and, asc, eq, isNull } from "drizzle-orm"
import type { DB } from "./db.ts"
import { projects, tasks, versions } from "./schema.ts"

const COLUMN_ORDER = ["doing", "todo", "done"]

// R43: every live task, grouped by project (by name). Concluído only counts the project's current version:
// a done task always has a version, and todo/doing have none (the left join leaves closedAt null for them).
// Inside a project: Fazendo, A fazer, Concluído, each by board position. `assigneeId` is "Minhas tasks".
export async function allTasks(db: DB, assigneeId?: number) {
  const rows = await db
    .select({
      projectId: projects.id,
      projectName: projects.name,
      number: tasks.number,
      title: tasks.title,
      status: tasks.status,
      assigneeId: tasks.assigneeId,
      tags: tasks.tags,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      versionName: versions.name,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(versions, eq(versions.id, tasks.versionId))
    .where(
      and(
        isNull(tasks.archivedAt),
        isNull(versions.closedAt),
        assigneeId === undefined ? undefined : eq(tasks.assigneeId, assigneeId),
      ),
    )
    .orderBy(asc(projects.name), asc(projects.id), asc(tasks.position), asc(tasks.id))
  type Row = (typeof rows)[number]
  const groups = new Map<
    number,
    { project: { id: number; name: string }; tasks: Omit<Row, "projectId" | "projectName">[] }
  >()
  for (const { projectId, projectName, ...task } of rows) {
    const group = groups.get(projectId) ?? { project: { id: projectId, name: projectName }, tasks: [] }
    group.tasks.push(task)
    groups.set(projectId, group)
  }
  // Array.sort is stable, so the board position order survives inside each column.
  return [...groups.values()].map((g) => ({
    ...g,
    tasks: g.tasks.sort((a, b) => COLUMN_ORDER.indexOf(a.status) - COLUMN_ORDER.indexOf(b.status)),
  }))
}
