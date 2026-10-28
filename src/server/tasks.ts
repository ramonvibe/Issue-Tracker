import { and, asc, count, eq, gt, isNotNull, isNull, lt, max, min, ne, type SQL, sql } from "drizzle-orm"
import { generateKeyBetween } from "fractional-indexing"
import { z } from "zod"
import { parseMentions } from "../shared/mentions.ts"
import type { DB, Tx } from "./db.ts"
import { AppError } from "./errors.ts"
import { getProject } from "./projects.ts"
import { projects, STATUSES, type Status, tasks, taskTransitions, users, versions } from "./schema.ts"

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
    // R6 R1: mentions leave the title and set the assignee; the title is validated after they leave.
    const people = await tx.select({ id: users.id, handle: users.handle }).from(users)
    const { title, assignee } = parseMentions(
      input.title,
      people.map((p) => p.handle),
    )
    if (!title) throw new AppError(422, "validation", "Informe o título além da menção")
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

export async function board(db: DB, projectId: number) {
  const project = await getProject(db, projectId)
  const [version] = await db
    .select({ id: versions.id, name: versions.name })
    .from(versions)
    .where(and(eq(versions.projectId, projectId), isNull(versions.closedAt)))
  if (!version) throw new Error("project without an open version")
  const rows = await db
    .select({
      number: tasks.number,
      title: tasks.title,
      status: tasks.status,
      position: tasks.position,
      assigneeId: tasks.assigneeId,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.projectId, projectId),
        isNull(tasks.archivedAt),
        // R18: Concluído shows the current version only (the selector arrives with versioning).
        sql`(${tasks.status} <> 'done' or ${tasks.versionId} = ${version.id})`,
      ),
    )
    .orderBy(asc(tasks.position), asc(tasks.id))
  const columns: Record<Status, Omit<(typeof rows)[number], "status">[]> = { todo: [], doing: [], done: [] }
  for (const { status, ...card } of rows) columns[status].push(card)
  const [archived] = await db
    .select({ n: count() })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNotNull(tasks.archivedAt)))
  return {
    project: { id: project.id, name: project.name, ghostsInMetrics: project.ghostsInMetrics },
    version,
    columns,
    archivedCount: archived?.n ?? 0,
  }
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
  return {
    number: task.number,
    title: task.title,
    description: task.description,
    priority: task.priority,
    dueDate: task.dueDate,
    assigneeId: task.assigneeId,
    status: task.status,
    versionId: task.versionId,
    archivedAt: task.archivedAt,
    createdAt: task.createdAt,
    transitions,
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
        // shortcut: ghosts (R17) arrive with versioning; until then reopening from a closed version is refused.
        if (version?.closedAt) {
          throw new AppError(
            409,
            "version_closed",
            "Reabrir tasks de versões fechadas chega no bolt de versionamento",
          )
        }
        versionId = null // R16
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
