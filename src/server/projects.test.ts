import { eq } from "drizzle-orm"
import { describe, expect, test } from "vitest"
import { createProject, listProjects, projectInput } from "./projects.ts"
import { versions } from "./schema.ts"
import { db } from "./test/db.ts"

describe("projects", () => {
  test("name is trimmed and limited to 1..80 characters", () => {
    expect(projectInput.parse({ name: "  Plataforma " })).toEqual({ name: "Plataforma" })
    expect(projectInput.safeParse({ name: "   " }).success).toBe(false)
    expect(projectInput.safeParse({ name: "x".repeat(81) }).success).toBe(false)
    expect(projectInput.safeParse({ name: "x".repeat(80) }).success).toBe(true)
  })

  test("R13 a new project is born with the open version v1", async () => {
    const project = await createProject(db, { name: "Plataforma" })
    const rows = await db.select().from(versions).where(eq(versions.projectId, project.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: "v1", closedAt: null })
    expect(project).toMatchObject({ nextTaskNumber: 1, ghostsInMetrics: true })
    expect(await listProjects(db)).toHaveLength(1)
  })

  test("R14 the database rejects a second open version in the same project, but not in another", async () => {
    const a = await createProject(db, { name: "A" })
    const b = await createProject(db, { name: "B" })
    await expect(db.insert(versions).values({ projectId: a.id, name: "v2" })).rejects.toThrow()
    // Closing v1 first makes room for exactly one new open version.
    await db.update(versions).set({ closedAt: new Date() }).where(eq(versions.projectId, a.id))
    await db.insert(versions).values({ projectId: a.id, name: "v2" })
    await expect(db.insert(versions).values({ projectId: a.id, name: "v3" })).rejects.toThrow()
    expect(await db.select().from(versions).where(eq(versions.projectId, b.id))).toHaveLength(1)
  })

  test("R14 version names are unique inside a project", async () => {
    const a = await createProject(db, { name: "A" })
    await db.update(versions).set({ closedAt: new Date() }).where(eq(versions.projectId, a.id))
    await expect(db.insert(versions).values({ projectId: a.id, name: "v1" })).rejects.toThrow()
  })
})
