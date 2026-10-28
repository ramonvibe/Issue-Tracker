import { beforeEach, describe, expect, test } from "vitest"
import { createUser } from "./auth.ts"
import { createProject } from "./projects.ts"
import { board, createTask, moveInput, moveTask, taskInput } from "./tasks.ts"
import { db } from "./test/db.ts"
import {
  closeInput,
  closeVersion,
  listVersions,
  renameInput,
  renameVersion,
  suggestNextName,
} from "./versions.ts"

let actor: { userId: number }
let projectId: number

beforeEach(async () => {
  const user = await createUser(db, {
    name: "Ana",
    email: "ana@example.com",
    password: "senha-segura-123",
    role: "admin",
  })
  actor = { userId: user.id }
  projectId = (await createProject(db, { name: "Plataforma" })).id
})

const create = (title: string) => createTask(db, projectId, taskInput.parse({ title }), actor)
const move = (number: number, status: "todo" | "doing" | "done") =>
  moveTask(db, projectId, number, moveInput.parse({ status }), actor)
const close = (name?: string) => closeVersion(db, projectId, closeInput.parse({ name }))
const names = async () => (await listVersions(db, projectId)).map((v) => `${v.name}${v.closedAt ? "" : "*"}`)

describe("versões", () => {
  test("R21 não fecha versão sem task concluída", async () => {
    await create("Só planejada")
    await expect(close()).rejects.toMatchObject({ status: 422, code: "version_empty" })
    expect(await names()).toEqual(["v1*"])
  })

  test("R19 R20 fechar encerra a atual e abre a próxima com o nome incrementado", async () => {
    const { number } = await create("Entregue")
    await move(number, "done")
    expect(await suggestNextName(db, projectId)).toBe("v2")
    const { opened } = await close()
    expect(opened.name).toBe("v2")
    expect(await names()).toEqual(["v2*", "v1"])
  })

  test("R19 CA2 depois de fechar, Concluído (versão atual) fica vazio e A fazer/Fazendo não mudam", async () => {
    const a = await create("A")
    const b = await create("B")
    const c = await create("C")
    await move(a.number, "done")
    await move(b.number, "done")
    await move(c.number, "doing")
    await close()
    const after = await board(db, projectId)
    expect(after.columns.done).toEqual([])
    expect(after.columns.doing.map((t) => t.number)).toEqual([c.number])
    expect(after.version.name).toBe("v2")
  })

  test("R20 nome editado no popover, sem repetir o de outra versão", async () => {
    const { number } = await create("X")
    await move(number, "done")
    await expect(close("v1")).rejects.toMatchObject({ status: 409, code: "version_name_taken" })
    expect(await names()).toEqual(["v1*"]) // the failed close rolled back
    expect((await close("2026.10")).opened.name).toBe("2026.10")
  })

  test("R20a só a versão aberta pode ser renomeada", async () => {
    const [v1] = await listVersions(db, projectId)
    await renameVersion(db, projectId, v1?.id as number, renameInput.parse({ name: "v1.0" }))
    expect(await names()).toEqual(["v1.0*"])
    const { number } = await create("X")
    await move(number, "done")
    await close()
    await expect(
      renameVersion(db, projectId, v1?.id as number, renameInput.parse({ name: "outra" })),
    ).rejects.toMatchObject({ status: 409, code: "version_closed" })
  })

  test("R22 dois fechamentos simultâneos abrem uma só versão", async () => {
    const { number } = await create("X")
    await move(number, "done")
    const results = await Promise.allSettled([close(), close()])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    expect(await names()).toEqual(["v2*", "v1"])
  })
})
