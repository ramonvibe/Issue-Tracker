// Imports a 1984 export (1984: `make export`, format in its scripts/EXPORT-FORMAT.md).
//   node src/server/import-1984.ts export-1984.json      (or: ... < export-1984.json)
//   docker compose exec -T app node src/server/import-1984.ts < export-1984.json
// Fields Motion has are mapped onto them; everything else is kept whole in tasks.legacy / projects.legacy and shown
// read-only in the task panel. One transaction: a failure imports nothing. Projects already imported are skipped.
import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { eq, sql } from "drizzle-orm"
import { generateKeyBetween } from "fractional-indexing"
import { nextVersionName } from "../shared/version-name.ts"
import { insertUser } from "./auth.ts"
import { connect, type DB, migrateDb, type Tx } from "./db.ts"
import { type Legacy1984, projects, type Status, tasks, taskTransitions, users, versions } from "./schema.ts"
import { AVATAR_MAX_BYTES, avatarType } from "./users.ts"

type Id = number | null
type When = string | null
type Activity = { actor_id: Id; kind: string; data: Record<string, unknown>; created_at: string }
type Issue = {
  id: number
  number: number
  title: string
  description: string
  type: string
  status: string
  priority: string
  assignee_id: Id
  reporter_id: Id
  estimated_minutes: number
  start_date: When
  due_date: When
  release_id: Id
  sprint_id: Id
  created_at: string
  updated_at: string
  closed_at: When
  labels: string[]
  subtasks: { title: string; completed: boolean; created_at: string }[]
  comments: { user_id: Id; body: string; created_at: string; updated_at: string }[]
  time_entries: {
    user_id: Id
    started_at: string
    ended_at: When
    duration_seconds: number | null
    description: string
  }[]
  commits: { sha: string; message: string; url: string; author_name: string; authored_at: When }[]
  pull_requests: { number: number; title: string; state: string; merged: boolean; url: string }[]
  activity: Activity[]
}
type Release = {
  id: number
  version: string
  name: string
  status: string
  created_at: string
  updated_at: string
  published_at: When
  [k: string]: unknown
}
type Sprint = { id: number; name: string; start_date: string; end_date: string; [k: string]: unknown }
type Project = {
  id: number
  key: string
  name: string
  description: string
  status: string
  created_at: string
  members: number[]
  releases: Release[]
  sprints: Sprint[]
  issues: Issue[]
}
type User = {
  id: number
  name: string
  email: string
  role: "admin" | "member"
  active: boolean
  created_at: string
  avatar_base64: string | null
}
type Workspace = {
  id: number
  name: string
  users: User[]
  activity: (Activity & { project_id: Id })[]
  projects: Project[]
}
export type Export1984 = { format: "1984-export"; version: 1; workspaces: Workspace[] }

export type ImportReport = { projects: number; skipped: number; tasks: number; usersCreated: number }

const STATUS: Record<string, Status> = {
  backlog: "todo",
  todo: "todo",
  in_progress: "doing",
  review: "doing",
  done: "done",
  canceled: "todo", // archived below
}
// Original states Motion has no column for stay visible as tags.
const STATUS_TAG: Record<string, string> = { backlog: "backlog", review: "review", canceled: "cancelada" }
const PRIORITY = { low: "low", medium: "medium", high: "high", urgent: "high" } as const
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

// 1984's own wording (internal/activity/service.go), so the history reads as it did there.
const ACTIVITY: Record<string, string> = {
  "issue.created": "criou esta tarefa",
  "issue.updated": "atualizou esta tarefa",
  "issue.assigned": "alterou a pessoa responsável",
  "issue.status_changed": "alterou o status",
  "issue.priority_changed": "alterou a prioridade",
  "issue.sprint_changed": "alterou a sprint",
  "comment.created": "adicionou um comentário",
  "timer.started": "iniciou um cronômetro",
  "timer.stopped": "parou o cronômetro",
  "time.added": "registrou tempo",
  "github.commit_linked": "vinculou um commit",
  "github.pr_linked": "vinculou um pull request",
  "github.pr_merged": "mesclou um pull request",
  "release.created": "criou uma versão",
  "release.published": "publicou uma versão",
  "release.updated": "atualizou uma versão",
  "release.changelog_saved": "salvou o histórico de alterações",
  "sprint.created": "criou uma sprint",
}
function activityText(kind: string, data: Record<string, unknown>) {
  let text = ACTIVITY[kind] ?? kind.replaceAll(".", " ")
  if (typeof data.to === "string" && data.to) text += ` para ${data.to.replaceAll("_", " ")}`
  if (typeof data.title === "string" && data.title) text += ` · ${data.title}`
  return text
}

// "Correção Urgente!" -> "correcao-urgente"; null when nothing usable is left.
export function toTag(label: string) {
  const tag = label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .replace(/-+$/, "")
    .slice(0, 30)
  return tag || null
}

function tagsOf(issue: Issue) {
  const raw = [
    issue.type,
    STATUS_TAG[issue.status],
    issue.priority === "urgent" ? "urgente" : null,
    ...issue.labels,
  ]
  const tags = [...new Set(raw.flatMap((t) => (t ? (toTag(t) ?? []) : [])))]
  return tags.slice(0, 20) // R40 limit; the full list stays in legacy.labels
}

function check(data: unknown): asserts data is Export1984 {
  const d = data as Partial<Export1984> | null
  if (d?.format !== "1984-export" || d.version !== 1 || !Array.isArray(d.workspaces))
    throw new Error("Arquivo não é um export do 1984 (format 1984-export, version 1)")
}

export async function import1984(db: DB, data: unknown): Promise<ImportReport> {
  check(data)
  return db.transaction(async (tx) => {
    const report: ImportReport = { projects: 0, skipped: 0, tasks: 0, usersCreated: 0 }
    for (const ws of data.workspaces) {
      const userIds = await importUsers(tx, ws.users, report)
      const names = new Map(ws.users.map((u) => [u.id, u.name]))
      for (const project of ws.projects) {
        const sourceId = `${ws.id}:${project.id}`
        const [done] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(sql`${projects.legacy}->>'sourceId' = ${sourceId}`)
        if (done) {
          report.skipped++
          continue
        }
        const activity = ws.activity.filter((a) => a.project_id === project.id)
        await importProject(tx, project, sourceId, activity, userIds, names)
        report.projects++
        report.tasks += project.issues.length
      }
    }
    return report
  })
}

// Matches people by email; creates the active ones that are missing, with an unknown random password (they get in
// through "Esqueci minha senha" or an admin). Deactivated 1984 users get no account: their name stays in legacy.
async function importUsers(tx: Tx, list: User[], report: ImportReport) {
  const ids = new Map<number, number>()
  for (const u of list) {
    const email = u.email.trim().toLowerCase()
    const [found] = await tx
      .select({ id: users.id, avatarVersion: users.avatarVersion })
      .from(users)
      .where(eq(sql`lower(${users.email})`, email))
    if (found) {
      ids.set(u.id, found.id)
      continue
    }
    if (!u.active) continue
    const created = await insertUser(tx, {
      name: u.name.slice(0, 80),
      email,
      password: randomBytes(24).toString("base64url"),
      role: u.role,
    })
    const avatar = u.avatar_base64 ? Buffer.from(u.avatar_base64, "base64") : null
    const type = avatar && avatar.length <= AVATAR_MAX_BYTES ? avatarType(avatar) : null
    await tx
      .update(users)
      .set({
        createdAt: new Date(u.created_at),
        ...(type ? { avatar, avatarType: type, avatarVersion: 1 } : {}),
      })
      .where(eq(users.id, created.id))
    ids.set(u.id, created.id)
    report.usersCreated++
  }
  return ids
}

async function importProject(
  tx: Tx,
  p: Project,
  sourceId: string,
  activity: Activity[],
  userIds: Map<number, number>,
  names: Map<number, string>,
) {
  const name = (id: Id) => (id === null ? null : (names.get(id) ?? null))
  const [row] = await tx
    .insert(projects)
    .values({
      name: p.name.slice(0, 80),
      nextTaskNumber: Math.max(0, ...p.issues.map((i) => i.number)) + 1,
      createdAt: new Date(p.created_at),
      legacy: {
        source: "1984",
        sourceId,
        key: p.key,
        name: p.name,
        description: p.description,
        status: p.status,
        members: p.members.map(name),
        releases: p.releases,
        sprints: p.sprints,
        activity: activity.map((a) => ({
          actor: name(a.actor_id),
          text: activityText(a.kind, a.data),
          at: a.created_at,
        })),
      },
    })
    .returning({ id: projects.id })
  const projectId = row!.id

  // Released/canceled releases become closed versions; Motion needs exactly one open version (R14), named after
  // the latest planning/active release when there is one.
  const taken = new Set<string>()
  const uniqueName = (wanted: string) => {
    let n = wanted.trim().slice(0, 30) || "v1"
    while (taken.has(n)) n = nextVersionName(n).slice(0, 30)
    taken.add(n)
    return n
  }
  const versionOf = new Map<number, number>()
  const closed = (r: Release) => r.status === "released" || r.status === "canceled"
  for (const r of p.releases.filter(closed)) {
    const [v] = await tx
      .insert(versions)
      .values({
        projectId,
        name: uniqueName(r.version),
        openedAt: new Date(r.created_at),
        closedAt: new Date(r.published_at ?? r.updated_at),
      })
      .returning({ id: versions.id })
    versionOf.set(r.id, v!.id)
  }
  const current = p.releases.filter((r) => !closed(r)).at(-1)
  const [open] = await tx
    .insert(versions)
    .values({
      projectId,
      name: uniqueName(current?.version ?? (taken.size ? nextVersionName([...taken].at(-1)!) : "v1")),
      openedAt: new Date(current?.created_at ?? p.created_at),
    })
    .returning({ id: versions.id })

  const releases = new Map(p.releases.map((r) => [r.id, r]))
  const sprints = new Map(p.sprints.map((s) => [s.id, s]))
  const lastKey = new Map<Status, string | null>()
  const ordered = [...p.issues].sort(
    (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || a.number - b.number,
  )
  for (const issue of ordered) {
    const status = STATUS[issue.status] ?? "todo"
    const position = generateKeyBetween(lastKey.get(status) ?? null, null)
    lastKey.set(status, position)
    const release = issue.release_id ? releases.get(issue.release_id) : undefined
    const sprint = issue.sprint_id ? sprints.get(issue.sprint_id) : undefined
    const closedAt = issue.closed_at ?? issue.updated_at
    const legacy: Legacy1984 = {
      source: "1984",
      key: `${p.key}-${issue.number}`,
      type: issue.type,
      status: issue.status,
      priority: issue.priority,
      reporter: name(issue.reporter_id),
      assignee: name(issue.assignee_id),
      estimatedMinutes: issue.estimated_minutes,
      startDate: issue.start_date,
      dueDate: issue.due_date,
      closedAt: issue.closed_at,
      createdAt: issue.created_at,
      updatedAt: issue.updated_at,
      release: release ? { version: release.version, name: release.name, status: release.status } : null,
      sprint: sprint ? { name: sprint.name, startDate: sprint.start_date, endDate: sprint.end_date } : null,
      labels: issue.labels,
      subtasks: issue.subtasks.map((s) => ({
        title: s.title,
        completed: s.completed,
        createdAt: s.created_at,
      })),
      comments: issue.comments.map((c) => ({
        author: name(c.user_id),
        body: c.body,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      })),
      timeEntries: issue.time_entries.map((t) => ({
        author: name(t.user_id),
        startedAt: t.started_at,
        endedAt: t.ended_at,
        seconds: t.duration_seconds,
        description: t.description,
      })),
      commits: issue.commits.map((c) => ({
        sha: c.sha,
        message: c.message,
        url: c.url,
        author: c.author_name,
        at: c.authored_at,
      })),
      pullRequests: issue.pull_requests.map(({ number, title, state, merged, url }) => ({
        number,
        title,
        state,
        merged,
        url,
      })),
      activity: issue.activity.map((a) => ({
        actor: name(a.actor_id),
        text: activityText(a.kind, a.data),
        at: a.created_at,
      })),
    }
    const [task] = await tx
      .insert(tasks)
      .values({
        projectId,
        number: issue.number,
        title: issue.title,
        description: issue.description || null,
        priority: PRIORITY[issue.priority as keyof typeof PRIORITY] ?? null,
        dueDate: issue.due_date,
        assigneeId: issue.assignee_id ? (userIds.get(issue.assignee_id) ?? null) : null,
        tags: tagsOf(issue),
        status,
        position,
        versionId: status === "done" ? (versionOf.get(issue.release_id ?? -1) ?? open!.id) : null,
        archivedAt: issue.status === "canceled" ? new Date(closedAt) : null,
        legacy,
        createdAt: new Date(issue.created_at),
        updatedAt: new Date(issue.updated_at),
      })
      .returning({ id: tasks.id })
    const actor = (id: Id) => (id === null ? null : (userIds.get(id) ?? null))
    await tx
      .insert(taskTransitions)
      .values(transitions(issue, status, closedAt, actor).map((t) => ({ ...t, taskId: task!.id })))
  }
}

// Column history for metrics: 1984's status changes, mapped to Motion's columns, starting at creation and always
// ending in the task's current column.
export function transitions(
  issue: Issue,
  status: Status,
  closedAt: string,
  actor: (id: Id) => number | null,
) {
  const changes = issue.activity.filter((a) => a.kind === "issue.status_changed")
  const first = changes[0]?.data.from
  const out: { fromStatus: Status | null; toStatus: Status; actorId: number | null; at: Date }[] = [
    {
      fromStatus: null,
      toStatus: STATUS[typeof first === "string" ? first : issue.status] ?? "todo",
      actorId: actor(issue.reporter_id),
      at: new Date(issue.created_at),
    },
  ]
  for (const c of changes) {
    const to = STATUS[String(c.data.to)]
    const from = out.at(-1)!.toStatus
    if (to && to !== from)
      out.push({ fromStatus: from, toStatus: to, actorId: actor(c.actor_id), at: new Date(c.created_at) })
  }
  const last = out.at(-1)!.toStatus
  if (last !== status)
    out.push({
      fromStatus: last,
      toStatus: status,
      actorId: null,
      at: new Date(status === "done" ? closedAt : issue.updated_at),
    })
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  const data = JSON.parse(readFileSync(file ?? 0, "utf8"))
  const db = connect(process.env.DATABASE_URL ?? "postgres://horizonte:horizonte@127.0.0.1:5434/horizonte")
  try {
    await migrateDb(db)
    const r = await import1984(db, data)
    console.log(
      `1984 importado: ${r.projects} projeto(s), ${r.tasks} task(s), ${r.usersCreated} usuário(s) criado(s)` +
        (r.skipped ? `, ${r.skipped} projeto(s) já importado(s) ignorado(s)` : ""),
    )
  } finally {
    await db.$client.end()
  }
}
