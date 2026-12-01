import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core"

const id = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity()
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
const ref = (name: string) => bigint(name, { mode: "number" })
const tstz = (name: string) => timestamp(name, { withTimezone: true })
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" })

export const ROLES = ["admin", "member"] as const
export const STATUSES = ["todo", "doing", "done"] as const
export type Status = (typeof STATUSES)[number]
export const PRIORITIES = ["low", "medium", "high"] as const

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    handle: text("handle").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role", { enum: ROLES }).notNull().default("member"),
    // R47: profile photo. avatarVersion goes in the image URL, so browsers cache each version forever.
    avatar: bytea("avatar"),
    avatarType: text("avatar_type"),
    avatarVersion: integer("avatar_version").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_email_uidx").on(sql`lower(${t.email})`),
    uniqueIndex("users_handle_uidx").on(sql`lower(${t.handle})`),
    check("users_role_check", sql`${t.role} in ('admin', 'member')`),
    check("users_handle_check", sql`${t.handle} ~ '^[a-z0-9._-]{2,30}$'`),
  ],
)

export const sessions = pgTable("sessions", {
  // SHA-256 hex of the cookie token; the raw token is never stored.
  tokenHash: text("token_hash").primaryKey(),
  userId: ref("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: tstz("expires_at").notNull(),
})

// Used from bolt 3 on.
export const invites = pgTable("invites", {
  tokenHash: text("token_hash").primaryKey(),
  createdBy: ref("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: tstz("expires_at").notNull(),
  usedAt: tstz("used_at"),
})

// R48: "Esqueci minha senha". Same shape as invites: only the hash is stored, single use.
export const passwordResets = pgTable("password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  userId: ref("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  expiresAt: tstz("expires_at").notNull(),
  usedAt: tstz("used_at"),
})

export const projects = pgTable(
  "projects",
  {
    id: id(),
    name: text("name").notNull(),
    nextTaskNumber: integer("next_task_number").notNull().default(1),
    ghostsInMetrics: boolean("ghosts_in_metrics").notNull().default(true),
    // Everything a project brought from another tracker that has no column here (see import-1984.ts).
    legacy: jsonb("legacy").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [check("projects_name_check", sql`length(${t.name}) between 1 and 80`)],
)

export const versions = pgTable(
  "versions",
  {
    id: id(),
    projectId: ref("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    openedAt: tstz("opened_at").notNull().defaultNow(),
    closedAt: tstz("closed_at"),
  },
  (t) => [
    unique("versions_project_name_unique").on(t.projectId, t.name),
    // R14: exactly one open version per project (the row is created together with the project, R13).
    uniqueIndex("versions_one_open_uidx").on(t.projectId).where(sql`${t.closedAt} is null`),
    check("versions_name_check", sql`length(${t.name}) between 1 and 30`),
  ],
)

type When = string | null
export type Legacy1984 = {
  source: "1984"
  key: string
  type: string
  status: string
  priority: string
  reporter: string | null
  assignee: string | null
  estimatedMinutes: number
  startDate: When
  dueDate: When
  closedAt: When
  createdAt: string
  updatedAt: string
  release: { version: string; name: string; status: string } | null
  sprint: { name: string; startDate: string; endDate: string } | null
  labels: string[]
  subtasks: { title: string; completed: boolean; createdAt: string }[]
  comments: { author: string | null; body: string; createdAt: string; updatedAt: string }[]
  timeEntries: {
    author: string | null
    startedAt: string
    endedAt: When
    seconds: number | null
    description: string
  }[]
  commits: { sha: string; message: string; url: string; author: string; at: When }[]
  pullRequests: { number: number; title: string; state: string; merged: boolean; url: string }[]
  activity: { actor: string | null; text: string; at: string }[]
}

// Fractional-indexing keys compare by byte order; the default collation would sort "a" and "B" wrongly.
const byteText = customType<{ data: string }>({ dataType: () => 'text collate "C"' })

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    projectId: ref("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    priority: text("priority", { enum: PRIORITIES }),
    dueDate: date("due_date", { mode: "string" }),
    assigneeId: ref("assignee_id").references(() => users.id, { onDelete: "set null" }),
    // R40: lowercase, no repeats, each `[a-z][a-z0-9_-]{0,29}` (validated by zod at the edge).
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    status: text("status", { enum: STATUSES }).notNull().default("todo"),
    position: byteText("position").notNull(),
    versionId: ref("version_id").references(() => versions.id),
    archivedAt: tstz("archived_at"),
    // Read-only record of a task imported from 1984; shown in the task panel.
    legacy: jsonb("legacy").$type<Legacy1984>(),
    createdAt: createdAt(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("tasks_project_number_unique").on(t.projectId, t.number),
    index("tasks_board_idx").on(t.projectId, t.status, t.position),
    check("tasks_title_check", sql`length(trim(${t.title})) between 1 and 240`),
    check("tasks_status_check", sql`${t.status} in ('todo', 'doing', 'done')`),
    check("tasks_priority_check", sql`${t.priority} is null or ${t.priority} in ('low', 'medium', 'high')`),
    check("tasks_done_version_check", sql`(${t.status} = 'done') = (${t.versionId} is not null)`),
  ],
)

// Insert-only history of column changes; metrics (bolt 5) are computed from it.
export const taskTransitions = pgTable(
  "task_transitions",
  {
    id: id(),
    taskId: ref("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    fromStatus: text("from_status", { enum: STATUSES }),
    toStatus: text("to_status", { enum: STATUSES }).notNull(),
    actorId: ref("actor_id").references(() => users.id, { onDelete: "set null" }),
    at: tstz("at").notNull().defaultNow(),
  },
  (t) => [
    index("task_transitions_task_idx").on(t.taskId, t.at),
    index("task_transitions_to_idx").on(t.toStatus, t.at),
  ],
)

// Used from bolt 4 on; insert-only.
export const taskGhosts = pgTable("task_ghosts", {
  id: id(),
  taskId: ref("task_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  versionId: ref("version_id")
    .notNull()
    .references(() => versions.id),
  completedAt: tstz("completed_at").notNull(),
  revivedAt: tstz("revived_at").notNull(),
})
