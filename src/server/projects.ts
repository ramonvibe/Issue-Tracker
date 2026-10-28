import { asc, eq } from "drizzle-orm"
import { z } from "zod"
import type { DB } from "./db.ts"
import { AppError } from "./errors.ts"
import { projects, versions } from "./schema.ts"

export const projectInput = z.object({ name: z.string().trim().min(1, "Informe o nome").max(80) })

export type Project = typeof projects.$inferSelect

// R13: a project is born with its open version "v1", in the same transaction.
export function createProject(db: DB, input: z.infer<typeof projectInput>): Promise<Project> {
  return db.transaction(async (tx) => {
    const [project] = await tx.insert(projects).values(input).returning()
    if (!project) throw new Error("insert returned no row")
    await tx.insert(versions).values({ projectId: project.id, name: "v1" })
    return project
  })
}

// R39: rename and the ghosts flag (stored as projects.ghosts_in_metrics; the UI shows it inverted).
export const projectPatch = z.object({
  name: projectInput.shape.name.optional(),
  ghostsInMetrics: z.boolean().optional(),
})

export async function updateProject(db: DB, id: number, input: z.infer<typeof projectPatch>) {
  const [project] =
    Object.keys(input).length > 0
      ? await db.update(projects).set(input).where(eq(projects.id, id)).returning()
      : [await getProject(db, id)]
  if (!project) throw new AppError(404, "not_found", "Projeto não encontrado")
  return project
}

export const listProjects = (db: DB) =>
  db.select().from(projects).orderBy(asc(projects.name), asc(projects.id))

export async function getProject(db: DB, id: number): Promise<Project> {
  const [project] = await db.select().from(projects).where(eq(projects.id, id))
  if (!project) throw new AppError(404, "not_found", "Projeto não encontrado")
  return project
}
