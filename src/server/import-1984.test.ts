import { asc, eq } from "drizzle-orm"
import { expect, test } from "vitest"
import { setup } from "./auth.ts"
import { import1984, toTag } from "./import-1984.ts"
import { projects, tasks, taskTransitions, users, versions } from "./schema.ts"
import { db } from "./test/db.ts"

const at = (d: number) => `2026-0${d}-01T12:00:00+00:00`
const issue = (over: Record<string, unknown>) => ({
  description: "",
  type: "task",
  priority: "medium",
  assignee_id: null,
  reporter_id: 1,
  estimated_minutes: 0,
  start_date: null,
  due_date: null,
  release_id: null,
  sprint_id: null,
  created_at: at(1),
  updated_at: at(2),
  closed_at: null,
  labels: [],
  subtasks: [],
  comments: [],
  time_entries: [],
  commits: [],
  pull_requests: [],
  activity: [],
  ...over,
})

const data = {
  format: "1984-export",
  version: 1,
  workspaces: [
    {
      id: 1,
      name: "W",
      activity: [],
      users: [
        {
          id: 1,
          name: "Ana Souza",
          email: "ANA@x.com",
          role: "admin",
          active: true,
          created_at: at(1),
          avatar_base64: null,
        },
        {
          id: 2,
          name: "Bruno",
          email: "bruno@x.com",
          role: "member",
          active: true,
          created_at: at(1),
          avatar_base64: null,
        },
        {
          id: 3,
          name: "Velho",
          email: "velho@x.com",
          role: "member",
          active: false,
          created_at: at(1),
          avatar_base64: null,
        },
      ],
      projects: [
        {
          id: 7,
          key: "APP",
          name: "App",
          description: "d",
          status: "active",
          created_at: at(1),
          members: [1, 2],
          sprints: [{ id: 1, name: "S1", start_date: "2026-01-01", end_date: "2026-01-14" }],
          releases: [
            {
              id: 1,
              version: "1.0",
              name: "",
              status: "released",
              created_at: at(1),
              updated_at: at(2),
              published_at: at(3),
            },
            {
              id: 2,
              version: "1.1",
              name: "",
              status: "planning",
              created_at: at(3),
              updated_at: at(3),
              published_at: null,
            },
          ],
          issues: [
            issue({
              id: 10,
              number: 3,
              title: "Bug urgente",
              type: "bug",
              status: "done",
              priority: "urgent",
              assignee_id: 2,
              release_id: 1,
              sprint_id: 1,
              closed_at: at(4),
              labels: ["Correção Rápida"],
              comments: [{ user_id: 3, body: "oi", created_at: at(2), updated_at: at(2) }],
              activity: [
                {
                  actor_id: 2,
                  kind: "issue.status_changed",
                  data: { from: "backlog", to: "in_progress" },
                  created_at: at(2),
                },
                {
                  actor_id: 2,
                  kind: "issue.status_changed",
                  data: { from: "in_progress", to: "review" },
                  created_at: at(3),
                },
                {
                  actor_id: 2,
                  kind: "issue.status_changed",
                  data: { from: "review", to: "done" },
                  created_at: at(4),
                },
              ],
            }),
            issue({ id: 11, number: 5, title: "Cancelada", status: "canceled", assignee_id: 3 }),
          ],
        },
      ],
    },
  ],
}

test("imports a 1984 export without losing data, and only once", async () => {
  await setup(db, { name: "Ana", email: "ana@x.com", password: "segredo-longo-123" })

  expect(await import1984(db, data)).toEqual({ projects: 1, skipped: 0, tasks: 2, usersCreated: 1 })

  const people = await db.select({ email: users.email }).from(users).orderBy(asc(users.id))
  expect(people.map((p) => p.email)).toEqual(["ana@x.com", "bruno@x.com"]) // matched, created, inactive skipped

  const [project] = await db.select().from(projects)
  expect(project).toMatchObject({ name: "App", nextTaskNumber: 6 })
  const vs = await db.select().from(versions).orderBy(asc(versions.id))
  expect(vs.map((v) => [v.name, v.closedAt !== null])).toEqual([
    ["1.0", true],
    ["1.1", false],
  ])

  const [bug, canceled] = await db.select().from(tasks).orderBy(asc(tasks.number))
  expect(bug).toMatchObject({
    number: 3,
    status: "done",
    priority: "high",
    versionId: vs[0]!.id,
    tags: ["bug", "urgente", "correcao-rapida"],
  })
  expect(bug!.createdAt.toISOString()).toBe("2026-01-01T12:00:00.000Z")
  expect(bug!.legacy).toMatchObject({
    key: "APP-3",
    reporter: "Ana Souza",
    assignee: "Bruno",
    sprint: { name: "S1" },
    comments: [{ author: "Velho", body: "oi" }],
  })
  expect(canceled).toMatchObject({ status: "todo", assigneeId: null, tags: ["task", "cancelada"] })
  expect(canceled!.archivedAt).not.toBeNull()

  const moves = await db
    .select({ from: taskTransitions.fromStatus, to: taskTransitions.toStatus })
    .from(taskTransitions)
    .where(eq(taskTransitions.taskId, bug!.id))
    .orderBy(asc(taskTransitions.at))
  expect(moves).toEqual([
    { from: null, to: "todo" },
    { from: "todo", to: "doing" },
    { from: "doing", to: "done" },
  ])

  expect(await import1984(db, data)).toMatchObject({ projects: 0, skipped: 1 })
  await expect(import1984(db, { format: "outro" })).rejects.toThrow("export do 1984")
})

test("toTag", () => {
  expect(toTag("Correção Rápida!")).toBe("correcao-rapida")
  expect(toTag("123 front")).toBe("front")
  expect(toTag("!!!")).toBeNull()
})
