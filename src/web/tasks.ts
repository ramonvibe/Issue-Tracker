import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { InferRequestType, InferResponseType } from "hono/client"
import { parseMentions } from "../shared/mentions.ts"
import { parseTags } from "../shared/tags.ts"
import { api, unwrap } from "./api.ts"
import {
  addCard,
  type Board,
  type CardFields,
  moveCard,
  type Placement,
  patchCard,
  removeCard,
} from "./board-cache.ts"
import type { User } from "./people.tsx"

type TaskApi = (typeof api.projects)[":id"]["tasks"][":n"]
export type TaskDetail = InferResponseType<TaskApi["$get"], 200>
export type TaskPatch = InferRequestType<TaskApi["$patch"]>["json"]

export const COLUMNS = [
  { status: "todo", title: "A fazer" },
  { status: "doing", title: "Fazendo" },
  { status: "done", title: "Concluído" },
] as const

export type Status = (typeof COLUMNS)[number]["status"]
export const STATUS_LABEL = Object.fromEntries(COLUMNS.map((c) => [c.status, c.title])) as Record<
  Status,
  string
>

let tempNumber = 0

// Every mutation applies its effect to the cache first (well under 100 ms), rolls back if the server
// refuses, and refetches afterwards so the cache converges on the server's truth (R32).
export function useTaskMutations(projectId: number, view: string = "current") {
  const queryClient = useQueryClient()
  const boardKey = ["board", projectId, view]
  // Mutation keys omit the view: they count together whatever Concluído filter is on screen.
  const mutationKey = ["board", projectId]
  const param = { id: String(projectId) }

  const optimistic = async (apply: (b: Board) => Board) => {
    await queryClient.cancelQueries({ queryKey: boardKey })
    const snapshot = queryClient.getQueryData<Board>(boardKey)
    if (snapshot) queryClient.setQueryData(boardKey, apply(snapshot))
    return snapshot
  }
  const rollback = (snapshot: Board | undefined) => {
    if (snapshot) queryClient.setQueryData(boardKey, snapshot)
  }
  // Refetch only after the last in-flight mutation: an earlier response would erase later optimistic cards.
  const refresh = () => {
    // Prefix match: creates and moves of this board count together.
    if (queryClient.isMutating({ mutationKey }) <= 1) {
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: mutationKey }),
        queryClient.invalidateQueries({ queryKey: ["metrics", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["task", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["graveyard", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["tags", projectId] }),
      ])
    }
  }

  return {
    create: useMutation({
      mutationKey: [...mutationKey, "create"],
      mutationFn: (title: string) => unwrap(api.projects[":id"].tasks.$post({ param, json: { title } })),
      onMutate: (raw) => {
        // R6 R1: same parsing as the server, with the cached people list.
        const people = queryClient.getQueryData<User[]>(["users"]) ?? []
        const mentioned = parseMentions(
          raw,
          people.map((u) => u.handle),
        )
        // R40: tags leave the title right after the mentions.
        const { title, tags } = parseTags(mentioned.title)
        const assignee = mentioned.assignee
        if (!title) throw new Error("Informe o título além da menção e das tags")
        const assigneeId = people.find((u) => u.handle.toLowerCase() === assignee)?.id ?? null
        return optimistic((b) =>
          addCard(b, {
            number: --tempNumber,
            title,
            position: "",
            versionId: null,
            versionName: null,
            pastVersions: [],
            assigneeId,
            priority: null,
            dueDate: null,
            tags,
            pending: true,
          }),
        )
      },
      onError: (_e, _v, snapshot) => rollback(snapshot),
      onSettled: () => refresh(),
    }),
    move: useMutation({
      mutationKey: [...mutationKey, "move"],
      mutationFn: ({ number, ...json }: { number: number; status: Status } & Placement) =>
        unwrap(api.projects[":id"].tasks[":n"].move.$post({ param: { ...param, n: String(number) }, json })),
      onMutate: ({ number, status, after, before }) =>
        optimistic((b) => moveCard(b, number, status, { after, before })),
      onError: (_e, _v, snapshot) => rollback(snapshot),
      onSettled: () => refresh(),
    }),
    // R5 R8 R9: title, assignee and optional fields; the card and the open panel update at once.
    patch: useMutation({
      mutationKey: [...mutationKey, "patch"],
      mutationFn: ({ number, ...json }: { number: number } & TaskPatch) =>
        unwrap(api.projects[":id"].tasks[":n"].$patch({ param: { ...param, n: String(number) }, json })),
      onMutate: async ({ number, ...fields }) => {
        const taskKey = ["task", projectId, number]
        const card: CardFields = {}
        for (const k of ["title", "assigneeId", "priority", "dueDate", "tags"] as const) {
          if (fields[k] !== undefined) Object.assign(card, { [k]: fields[k] })
        }
        const board = await optimistic((b) => patchCard(b, number, card))
        await queryClient.cancelQueries({ queryKey: taskKey })
        const task = queryClient.getQueryData<TaskDetail>(taskKey)
        if (task) queryClient.setQueryData(taskKey, { ...task, ...fields })
        return { board, task, taskKey }
      },
      onError: (_e, _v, ctx) => {
        if (!ctx) return
        rollback(ctx.board)
        if (ctx.task) queryClient.setQueryData(ctx.taskKey, ctx.task)
      },
      onSettled: () => refresh(),
    }),
    // R36: burying is immediate; the toast offers "Desfazer" (restore).
    bury: useMutation({
      mutationKey: [...mutationKey, "bury"],
      mutationFn: (number: number) =>
        unwrap(api.projects[":id"].tasks[":n"].archive.$post({ param: { ...param, n: String(number) } })),
      onMutate: (number) => optimistic((b) => removeCard(b, number)),
      onError: (_e, _v, snapshot) => rollback(snapshot),
      onSettled: () => refresh(),
    }),
    restore: useMutation({
      mutationKey: [...mutationKey, "restore"],
      mutationFn: (number: number) =>
        unwrap(api.projects[":id"].tasks[":n"].restore.$post({ param: { ...param, n: String(number) } })),
      onSettled: () => refresh(),
    }),
    remove: useMutation({
      mutationKey: [...mutationKey, "remove"],
      mutationFn: (number: number) =>
        unwrap(api.projects[":id"].tasks[":n"].$delete({ param: { ...param, n: String(number) } })),
      onSettled: () => refresh(),
    }),
    // R19 R20: no optimistic update; the server decides (empty version, duplicate name).
    closeVersion: useMutation({
      mutationKey: [...mutationKey, "version"],
      mutationFn: (name: string) =>
        unwrap(api.projects[":id"].versions.close.$post({ param, json: { name } })),
      onSettled: () => refresh(),
    }),
    renameVersion: useMutation({
      mutationKey: [...mutationKey, "version"],
      mutationFn: ({ id, name }: { id: number; name: string }) =>
        unwrap(
          api.projects[":id"].versions[":versionId"].$patch({
            param: { ...param, versionId: String(id) },
            json: { name },
          }),
        ),
      onSettled: () => refresh(),
    }),
    // R39
    project: useMutation({
      mutationKey: [...mutationKey, "project"],
      mutationFn: (json: { name?: string; ghostsInMetrics?: boolean }) =>
        unwrap(api.projects[":id"].$patch({ param, json })),
      onMutate: (json) => optimistic((b) => ({ ...b, project: { ...b.project, ...json } })),
      onError: (_e, _v, snapshot) => rollback(snapshot),
      onSettled: () => refresh(),
    }),
  }
}

export const PRIORITY_LABEL = { high: "Alta", medium: "Média", low: "Baixa" } as const
