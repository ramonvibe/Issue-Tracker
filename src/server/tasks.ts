import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  max,
  min,
  ne,
  type SQL,
  sql,
} from "drizzle-orm"
import { generateKeyBetween } from "fractional-indexing"
import { z } from "zod"
import { parseMentions } from "../shared/mentions.ts"
import { parseTags } from "../shared/tags.ts"
import type { DB, Tx } from "./db.ts"
import { AppError } from "./errors.ts"
import { getProject } from "./projects.ts"
import {
  projects,
  STATUSES,
  type Status,
  taskGhosts,
  tasks,
  taskTransitions,
  users,
  versions,
} from "./schema.ts"

// R40: one tag, `[a-z][a-z0-9_-]{0,29}`, lowercase.
export const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_-]{0,29}$/, "Tag inválida: use letras, números, - ou _ (até 30)")
export const tagsSchema = z
  .array(tagSchema)
  .max(20, "No máximo 20 tags")
  .transform((tags) => [...new Set(tags)])

export const taskInput = z.object({ title: z.string().trim().min(1, "Informe o título").max(240) })
export const moveInput = z.object({
  status: z.enum(STATUSES),
  // Numbers of the cards that end up right above (`after`) and right below (`before`) the moved one.
  // Neither: the card goes to the top of the column (what the keyboard shortcuts do, R11).
  after: z.int().positive().optional(),
  before: z.int().positive().optional(),
})

export type Actor = { userId?: number }

const notFound = () => new AppError(404, "not_found", "Task não encontrada")

export function createTask(db: DB, projectId: number, input: z.infer<typeof taskInput>, actor: Actor) {
  return db.transaction(async (tx) => {
    // R6 R40 R1: mentions, then tags, leave the title; the title is validated after both are gone.
    const people = await tx.select({ id: users.id, handle: users.handle }).from(users)
    const mentioned = parseMentions(
      input.title,
      people.map((p) => p.handle),
    )
    const { title, tags } = parseTags(mentioned.title)
    const assignee = mentioned.assignee
    if (!title) throw new AppError(422, "validation", "Informe o título além da menção e das tags")
    const assigneeId = people.find((p) => p.handle.toLowerCase() === assignee)?.id
    // R3: the row lock on the project serializes creations, so numbers and positions never collide.
    const [project] = await tx
      .update(projects)
      .set({ nextTaskNumber: sql`${projects.nextTaskNumber} + 1` })
      .where(eq(projects.id, projectId))
      .returning({ number: sql<number>`${projects.nextTaskNumber} - 1` })
    if (!project) throw new AppError(404, "not_found", "Projeto não encontrado")
    const [top] = await tx
      .select({ position: min(tasks.position) })
      .from(tasks)
      .where(and(eq(tasks.projectId, projectId), eq(tasks.status, "todo")))
    const [task] = await tx
      .insert(tasks)
      .values({
        projectId,
        number: project.number,
        title,
        tags,
        assigneeId,
        position: generateKeyBetween(null, top?.position ?? null),
      })
      .returning()
    if (!task) throw new Error("insert returned no row")
    // R2: creation transition NULL -> todo, stamped with the task's own created_at.
    await tx.insert(taskTransitions).values({
      taskId: task.id,
      fromStatus: null,
      toStatus: "todo",
      actorId: actor.userId ?? null,
      at: task.createdAt,
    })
    return task
  })
}

// What Concluído shows (R18): the current version (default), one version by id, or all of them.
export type DoneView = number | "all" | undefined

export async function board(db: DB, projectId: number, view?: DoneView) {
  const project = await getProject(db, projectId)
  const allVersions = await db
    .select({ id: versions.id, name: versions.name, closedAt: versions.closedAt })
    .from(versions)
    .where(eq(versions.projectId, projectId))
    .orderBy(desc(versions.openedAt), desc(versions.id))
  const version = allVersions.find((v) => v.closedAt === null)
  if (!version) throw new Error("project without an open version")
  const shown = view ?? version.id
  if (shown !== "all" && !allVersions.some((v) => v.id === shown))
    throw new AppError(404, "not_found", "Versão não encontrada")
  const nameOf = new Map(allVersions.map((v) => [v.id, v.name]))
  const rows = await db
    .select({
      id: tasks.id,
      number: tasks.number,
      title: tasks.title,
      status: tasks.status,
      position: tasks.position,
      assigneeId: tasks.assigneeId,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      tags: tasks.tags,
      versionId: tasks.versionId,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.projectId, projectId),
        isNull(tasks.archivedAt),
        shown === "all" ? undefined : sql`(${tasks.status} <> 'done' or ${tasks.versionId} = ${shown})`,
      ),
    )
    .orderBy(asc(tasks.position), asc(tasks.id))
  const ghostRows = await db
    .select({
      taskId: taskGhosts.taskId,
      versionId: taskGhosts.versionId,
      completedAt: taskGhosts.completedAt,
      number: tasks.number,
      title: tasks.title,
      assigneeId: tasks.assigneeId,
      tags: tasks.tags,
    })
    .from(taskGhosts)
    .innerJoin(tasks, eq(tasks.id, taskGhosts.taskId))
    .where(and(eq(tasks.projectId, projectId), isNull(tasks.archivedAt)))
    .orderBy(desc(taskGhosts.completedAt), desc(taskGhosts.id))
  // R17a: "já concluída em v1" — the closed versions each task left behind as a ghost.
  const pastVersions = new Map<number, string[]>()
  for (const g of ghostRows)
    pastVersions.set(g.taskId, [...(pastVersions.get(g.taskId) ?? []), nameOf.get(g.versionId) as string])
  const columns: Record<
    Status,
    (Omit<(typeof rows)[number], "status" | "id"> & { versionName: string | null; pastVersions: string[] })[]
  > = {
    todo: [],
    doing: [],
    done: [],
  }
  for (const { status, id, ...card } of rows)
    columns[status].push({
      ...card,
      versionName: card.versionId === null ? null : (nameOf.get(card.versionId) ?? null),
      pastVersions: pastVersions.get(id) ?? [],
    })
  const [archived] = await db
    .select({ n: count() })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNotNull(tasks.archivedAt)))
  return {
    project: { id: project.id, name: project.name, ghostsInMetrics: project.ghostsInMetrics },
    version: { id: version.id, name: version.name },
    versions: allVersions.map((v) => ({ id: v.id, name: v.name, current: v.closedAt === null })),
    view: shown,
    columns,
    // R17: ghosts of the shown version(s), read-only, below the live cards of Concluído.
    ghosts: ghostRows
      .filter((g) => shown === "all" || g.versionId === shown)
      .map(({ taskId: _, ...g }) => ({ ...g, versionName: nameOf.get(g.versionId) as string })),
    archivedCount: archived?.n ?? 0,
  }
}

// R40: tags in use by non-archived tasks, most used first (ties alphabetical), for the autocomplete.
export async function projectTags(db: DB, projectId: number) {
  await getProject(db, projectId)
  const rows = await db.execute<{ tag: string }>(sql`
    select t.tag from ${tasks}, unnest(${tasks.tags}) as t(tag)
    where ${tasks.projectId} = ${projectId} and ${tasks.archivedAt} is null
    group by t.tag order by count(*) desc, t.tag`)
  return rows.map((r) => r.tag)
}

async function findTask(tx: DB | Tx, projectId: number, number: number, lock = false) {
  const query = tx
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.number, number)))
  const [task] = lock ? await query.for("update") : await query
  if (!task) throw notFound()
  return task
}

export async function getTask(db: DB, projectId: number, number: number) {
  const task = await findTask(db, projectId, number)
  const transitions = await db
    .select({
      from: taskTransitions.fromStatus,
      to: taskTransitions.toStatus,
      at: taskTransitions.at,
      actor: users.name,
    })
    .from(taskTransitions)
    .leftJoin(users, eq(users.id, taskTransitions.actorId))
    .where(eq(taskTransitions.taskId, task.id))
    .orderBy(asc(taskTransitions.at), asc(taskTransitions.id))
  const [version] = task.versionId
    ? await db.select({ name: versions.name }).from(versions).where(eq(versions.id, task.versionId))
    : []
  const ghosts = await db
    .select({ name: versions.name })
    .from(taskGhosts)
    .innerJoin(versions, eq(versions.id, taskGhosts.versionId))
    .where(eq(taskGhosts.taskId, task.id))
    .orderBy(asc(taskGhosts.completedAt))
  return {
    number: task.number,
    title: task.title,
    description: task.description,
    priority: task.priority,
    dueDate: task.dueDate,
    tags: task.tags,
    assigneeId: task.assigneeId,
    status: task.status,
    versionId: task.versionId,
    versionName: version?.name ?? null,
    pastVersions: ghosts.map((g) => g.name), // R17a
    archivedAt: task.archivedAt,
    createdAt: task.createdAt,
    transitions,
    legacy: task.legacy, // imported from 1984; null otherwise
  }
}

async function positionIn(
  tx: Tx,
  projectId: number,
  status: Status,
  selfId: number,
  input: z.infer<typeof moveInput>,
) {
  const neighbour = async (number: number | undefined) => {
    if (!number) return null
    const [row] = await tx
      .select({ id: tasks.id, status: tasks.status, position: tasks.position })
      .from(tasks)
      .where(and(eq(tasks.projectId, projectId), eq(tasks.number, number)))
    if (!row || row.status !== status || row.id === selfId) {
      throw new AppError(422, "invalid_position", `#${number} não está na coluna de destino`)
    }
    return row.position
  }
  const column = and(eq(tasks.projectId, projectId), eq(tasks.status, status), ne(tasks.id, selfId))
  const edge = async (agg: SQL<string | null>, where: SQL | undefined) =>
    (await tx.select({ p: agg }).from(tasks).where(where))[0]?.p ?? null
  let above = await neighbour(input.after)
  let below = await neighbour(input.before)
  if (above !== null && below === null)
    below = await edge(min(tasks.position), and(column, gt(tasks.position, above)))
  else if (above === null && below !== null)
    above = await edge(max(tasks.position), and(column, lt(tasks.position, below)))
  else if (above === null) below = await edge(min(tasks.position), column)
  try {
    return generateKeyBetween(above, below)
  } catch {
    throw new AppError(
      422,
      "invalid_position",
      "Posição inválida: a task de cima precisa vir antes da de baixo",
    )
  }
}

export function moveTask(
  db: DB,
  projectId: number,
  number: number,
  input: z.infer<typeof moveInput>,
  actor: Actor,
) {
  return db.transaction(async (tx) => {
    // R22: moves lock the project row (and then the task), so stamping and positions are serialized
    // against version closing and against other moves.
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .for("update")
    if (!project) throw new AppError(404, "not_found", "Projeto não encontrado")
    const task = await findTask(tx, projectId, number, true)
    const from = task.status
    const to = input.status

    let versionId = task.versionId
    if (from !== to) {
      if (to === "done") {
        const [current] = await tx
          .select({ id: versions.id })
          .from(versions)
          .where(and(eq(versions.projectId, projectId), isNull(versions.closedAt)))
        versionId = current?.id ?? null // R15
      } else if (from === "done") {
        const [version] = await tx
          .select({ closedAt: versions.closedAt })
          .from(versions)
          .where(eq(versions.id, task.versionId as number))
        if (version?.closedAt) {
          // R17: reopening a task of a closed version leaves a ghost there, dated by its last entry in done.
          const [finished] = await tx
            .select({ at: max(taskTransitions.at) })
            .from(taskTransitions)
            .where(and(eq(taskTransitions.taskId, task.id), eq(taskTransitions.toStatus, "done")))
          await tx.insert(taskGhosts).values({
            taskId: task.id,
            versionId: task.versionId as number,
            completedAt: finished?.at ?? task.updatedAt,
            revivedAt: sql`clock_timestamp()`,
          })
        }
        versionId = null // R16 (and R17: the task itself leaves the closed version)
      }
    }

    const keepPosition = from === to && input.after === undefined && input.before === undefined
    const position = keepPosition ? task.position : await positionIn(tx, projectId, to, task.id, input)
    const [updated] = await tx
      .update(tasks)
      .set({ status: to, position, versionId, updatedAt: sql`now()` })
      .where(eq(tasks.id, task.id))
      .returning({
        number: tasks.number,
        status: tasks.status,
        position: tasks.position,
        versionId: tasks.versionId,
      })
    // R12: a column change records a transition in the same transaction; reordering does not.
    if (from !== to) {
      await tx.insert(taskTransitions).values({
        taskId: task.id,
        fromStatus: from,
        toStatus: to,
        actorId: actor.userId ?? null,
        at: sql`clock_timestamp()`,
      })
    }
    return updated as NonNullable<typeof updated>
  })
}
