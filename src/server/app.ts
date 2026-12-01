import { getConnInfo } from "@hono/node-server/conninfo"
import { serveStatic } from "@hono/node-server/serve-static"
import { zValidator } from "@hono/zod-validator"
import { sql } from "drizzle-orm"
import { type Context, Hono, type MiddlewareHandler } from "hono"
import { bodyLimit } from "hono/body-limit"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import { HTTPException } from "hono/http-exception"
import { streamSSE } from "hono/streaming"
import { z } from "zod"
import { allTasks } from "./all-tasks.ts"
import {
  login,
  loginInput,
  logout,
  SESSION_TTL_SECONDS,
  type SessionUser,
  sessionUser,
  setup,
  setupInput,
  setupNeeded,
} from "./auth.ts"
import type { DB } from "./db.ts"
import { AppError } from "./errors.ts"
import { publish, subscribe } from "./events.ts"
import { acceptInvite, checkInvite, createInvite } from "./invites.ts"
import { metricsQuery, projectMetrics } from "./metrics-query.ts"
import { overviewMetrics } from "./overview-query.ts"
import {
  checkReset,
  type Mailer,
  requestReset,
  resetInput,
  resetPassword,
  resetRequestInput,
} from "./password-reset.ts"
import {
  createProject,
  getProject,
  listProjects,
  projectInput,
  projectPatch,
  updateProject,
} from "./projects.ts"
import { archiveTask, deleteTask, graveyard, patchInput, restoreTask, updateTask } from "./task-edit.ts"
import { board, createTask, getTask, moveInput, moveTask, projectTags, taskInput } from "./tasks.ts"
import {
  AVATAR_MAX_BYTES,
  adminPasswordInput,
  changeOwnPassword,
  changePasswordInput,
  getAvatar,
  listUsers,
  profileInput,
  removeAvatar,
  setAvatar,
  setPassword,
  updateProfile,
} from "./users.ts"
import {
  closeInput,
  closeVersion,
  listVersions,
  renameInput,
  renameVersion,
  suggestNextName,
} from "./versions.ts"

export type AppConfig = {
  db: DB
  // True when served over HTTPS: Secure + SameSite=None + Partitioned cookies, required inside the hub.cds.com.br iframe.
  secureCookies: boolean
  staticDir?: string
  // R48: without a mailer, "Esqueci minha senha" is off (the login page hides the link).
  mailer?: Mailer
  // Public address of the app, for links sent by email.
  baseUrl?: string
  // Behind a reverse proxy (Caddy in compose.prod.yaml) every request comes from the proxy's address; the
  // client's is the last X-Forwarded-For entry, the one the proxy itself appended.
  trustProxy?: boolean
}

type Env = { Variables: { user: SessionUser } }

// style-src allows inline styles: the boot loader in index.html and dnd-kit both inject <style>.
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; frame-ancestors 'self' https://hub.cds.com.br; form-action 'self'"

const HEARTBEAT_MS = 25_000
const CLIENT_ID = /^[\w-]{1,64}$/

const MAX_LOGIN_FAILURES = 10
const LOGIN_WINDOW_MS = 15 * 60 * 1000

const json = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (result) => {
    if (!result.success) {
      throw new AppError(422, "validation", result.error.issues[0]?.message ?? "Dados inválidos")
    }
  })

const query = <T extends z.ZodType>(schema: T) =>
  zValidator("query", schema, (result) => {
    if (!result.success) {
      throw new AppError(422, "validation", result.error.issues[0]?.message ?? "Filtro inválido")
    }
  })

// R18: the Concluído filter, `?v=<id>|all`; absent means the current version.
const boardQuery = z.object({ v: z.union([z.literal("all"), z.coerce.number().int().positive()]).optional() })

// R43: `?mine=1` narrows the cross-project pages to the signed-in user's tasks.
const mineQuery = z.object({ mine: z.literal("1").optional() })

// Path params arrive as strings; anything but a positive integer is a 404 rather than a database error.
const intParam = (c: Context, name: string, message: string) => {
  const value = Number(c.req.param(name))
  if (!Number.isSafeInteger(value) || value < 1) throw new AppError(404, "not_found", message)
  return value
}
const projectId = (c: Context) => intParam(c, "id", "Projeto não encontrado")
const taskNumber = (c: Context) => intParam(c, "n", "Task não encontrada")

// Tab id sent by the web client; events carry it so a tab never gets its own changes echoed back (R31).
const clientIdOf = (c: Context) => {
  const id = c.req.header("x-client-id")
  return id && CLIENT_ID.test(id) ? id : undefined
}

export function createApp({
  db,
  secureCookies,
  staticDir,
  mailer,
  baseUrl = "",
  trustProxy = false,
}: AppConfig) {
  const cookieName = secureCookies ? "__Host-hz_session" : "hz_session"
  const failures = new Map<string, { count: number; resetAt: number }>()

  const startSession = (c: Context, token: string) =>
    setCookie(c, cookieName, token, {
      path: "/",
      httpOnly: true,
      secure: secureCookies,
      // None is needed for the cross-site iframe; CSRF is covered by the same-origin check, not by the cookie.
      sameSite: secureCookies ? "None" : "Lax",
      partitioned: secureCookies,
      maxAge: SESSION_TTL_SECONDS,
    })

  const clientIp = (c: Context) => {
    const forwarded = trustProxy ? c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() : undefined
    if (forwarded) return forwarded
    try {
      return getConnInfo(c).remote.address ?? "unknown"
    } catch {
      return "unknown"
    }
  }

  const loginLimit: MiddlewareHandler = async (c, next) => {
    const ip = clientIp(c)
    const now = Date.now()
    const entry = failures.get(ip)
    if (entry && entry.resetAt > now && entry.count >= MAX_LOGIN_FAILURES) {
      throw new AppError(429, "rate_limited", "Muitas tentativas. Tente novamente em alguns minutos")
    }
    await next()
    if (c.res.status === 401) {
      if (failures.size >= 4096) for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k)
      const current = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + LOGIN_WINDOW_MS }
      failures.set(ip, { ...current, count: current.count + 1 })
    } else if (c.res.ok) {
      failures.delete(ip)
    }
  }

  // Always after the transaction committed (R31).
  const emit = (c: Context, project: number, kind: string, number?: number) =>
    publish(project, { kind, number, clientId: clientIdOf(c) })

  const requireUser: MiddlewareHandler<Env> = async (c, next) => {
    const token = getCookie(c, cookieName)
    const user = token ? await sessionUser(db, token) : null
    if (!user) throw new AppError(401, "unauthorized", "Faça login para continuar")
    c.set("user", user)
    await next()
  }

  const api = new Hono<Env>()
    // Public routes. Everything registered after `requireUser` needs a session.
    .get("/setup", async (c) =>
      c.json({ needed: await setupNeeded(db), passwordReset: mailer !== undefined }),
    )
    .post("/setup", json(setupInput), async (c) => {
      startSession(c, await setup(db, c.req.valid("json")))
      return c.body(null, 204)
    })
    .post("/session", loginLimit, json(loginInput), async (c) => {
      const { email, password } = c.req.valid("json")
      startSession(c, await login(db, email, password))
      return c.body(null, 204)
    })
    .get("/invites/:token", async (c) => {
      await checkInvite(db, c.req.param("token"))
      return c.json({ ok: true })
    })
    .post("/invites/:token", json(setupInput), async (c) => {
      startSession(c, await acceptInvite(db, c.req.param("token"), c.req.valid("json")))
      return c.body(null, 204)
    })
    .post("/password-resets", json(resetRequestInput), async (c) => {
      if (!mailer) throw new AppError(404, "not_found", "Redefinição de senha por email não está configurada")
      await requestReset(db, c.req.valid("json").email, mailer, baseUrl)
      return c.body(null, 204)
    })
    .get("/password-resets/:token", async (c) => {
      await checkReset(db, c.req.param("token"))
      return c.json({ ok: true })
    })
    .post("/password-resets/:token", json(resetInput), async (c) => {
      startSession(c, await resetPassword(db, c.req.param("token"), c.req.valid("json").password))
      return c.body(null, 204)
    })
    .use(requireUser)
    .delete("/session", async (c) => {
      await logout(db, getCookie(c, cookieName) ?? "")
      deleteCookie(c, cookieName, { path: "/", secure: secureCookies })
      return c.body(null, 204)
    })
    .get("/me", (c) => c.json(c.get("user")))
    .patch("/me", json(profileInput), async (c) => {
      await updateProfile(db, c.get("user").id, c.req.valid("json"))
      return c.json(await sessionUser(db, getCookie(c, cookieName) ?? ""))
    })
    .get("/users", async (c) => c.json(await listUsers(db)))
    .put("/me/password", json(changePasswordInput), async (c) => {
      await changeOwnPassword(db, c.get("user").id, c.req.valid("json"), getCookie(c, cookieName) ?? "")
      return c.body(null, 204)
    })
    // An admin sets someone's password (no email needed); that person's sessions end.
    .put("/users/:id/password", json(adminPasswordInput), async (c) => {
      if (c.get("user").role !== "admin") {
        throw new AppError(403, "forbidden", "Só administradores podem redefinir senhas")
      }
      await setPassword(db, intParam(c, "id", "Usuário não encontrado"), c.req.valid("json").password)
      return c.body(null, 204)
    })
    // R47: the raw image is the body (no multipart); the server checks its type from the bytes.
    .put(
      "/me/avatar",
      bodyLimit({
        maxSize: AVATAR_MAX_BYTES,
        onError: () => {
          throw new AppError(413, "avatar_too_large", "A foto deve ter até 5 MB")
        },
      }),
      async (c) => {
        await setAvatar(db, c.get("user").id, new Uint8Array(await c.req.arrayBuffer()))
        return c.json(await sessionUser(db, getCookie(c, cookieName) ?? ""))
      },
    )
    .delete("/me/avatar", async (c) => {
      await removeAvatar(db, c.get("user").id)
      return c.json(await sessionUser(db, getCookie(c, cookieName) ?? ""))
    })
    .get("/users/:id/avatar", async (c) => {
      const avatar = await getAvatar(db, intParam(c, "id", "Usuário não encontrado"))
      // The URL carries ?v=<version>, so a cached copy never goes stale.
      c.header("Cache-Control", "private, max-age=31536000, immutable")
      c.header("Content-Type", avatar.type)
      return c.body(new Uint8Array(avatar.data))
    })
    .post("/invites", async (c) => {
      if (c.get("user").role !== "admin") {
        throw new AppError(403, "forbidden", "Só administradores podem convidar")
      }
      return c.json({ token: await createInvite(db, c.get("user").id) }, 201)
    })
    .get("/overview", query(mineQuery), async (c) =>
      c.json(await overviewMetrics(db, c.req.valid("query").mine ? c.get("user").id : undefined)),
    )
    .get("/tasks", query(mineQuery), async (c) =>
      c.json(await allTasks(db, c.req.valid("query").mine ? c.get("user").id : undefined)),
    )
    .get("/projects", async (c) => c.json(await listProjects(db)))
    .post("/projects", json(projectInput), async (c) =>
      c.json(await createProject(db, c.req.valid("json")), 201),
    )
    .patch("/projects/:id", json(projectPatch), async (c) => {
      const project = await updateProject(db, projectId(c), c.req.valid("json"))
      emit(c, project.id, "project")
      return c.json({ id: project.id, name: project.name, ghostsInMetrics: project.ghostsInMetrics })
    })
    .get("/projects/:id/events", async (c) => {
      const id = (await getProject(db, projectId(c))).id
      const self = c.req.query("clientId")
      return streamSSE(c, async (stream) => {
        const unsubscribe = subscribe(id, (event) => {
          if (self && event.clientId === self) return
          void stream.writeSSE({
            event: "change",
            data: JSON.stringify({ kind: event.kind, number: event.number }),
          })
        })
        // The first bytes also flush the headers, so EventSource fires `open` right away.
        await stream.write("retry: 1000\n\n")
        const heartbeat = setInterval(() => void stream.write(": ping\n\n"), HEARTBEAT_MS)
        await new Promise<void>((resolve) => stream.onAbort(resolve))
        clearInterval(heartbeat)
        unsubscribe()
      })
    })
    .get("/projects/:id/board", query(boardQuery), async (c) =>
      c.json(await board(db, projectId(c), c.req.valid("query").v)),
    )
    .get("/projects/:id/metrics", query(metricsQuery), async (c) =>
      c.json(await projectMetrics(db, projectId(c), c.req.valid("query"))),
    )
    .get("/projects/:id/versions", async (c) => c.json(await listVersions(db, projectId(c))))
    .get("/projects/:id/versions/next-name", async (c) =>
      c.json({ name: await suggestNextName(db, projectId(c)) }),
    )
    .post("/projects/:id/versions/close", json(closeInput), async (c) => {
      const id = projectId(c)
      const { closed, opened } = await closeVersion(db, id, c.req.valid("json"))
      emit(c, id, "version")
      return c.json({
        closed: { id: closed.id, name: closed.name },
        opened: { id: opened.id, name: opened.name },
      })
    })
    .patch("/projects/:id/versions/:versionId", json(renameInput), async (c) => {
      const id = projectId(c)
      const version = await renameVersion(
        db,
        id,
        intParam(c, "versionId", "Versão não encontrada"),
        c.req.valid("json"),
      )
      emit(c, id, "version")
      return c.json({ id: version.id, name: version.name })
    })
    .get("/projects/:id/tags", async (c) => c.json(await projectTags(db, projectId(c))))
    .get("/projects/:id/graveyard", async (c) => c.json(await graveyard(db, projectId(c))))
    .post("/projects/:id/tasks", json(taskInput), async (c) => {
      const id = projectId(c)
      const task = await createTask(db, id, c.req.valid("json"), { userId: c.get("user").id })
      emit(c, id, "create", task.number)
      return c.json(task, 201)
    })
    .get("/projects/:id/tasks/:n", async (c) => c.json(await getTask(db, projectId(c), taskNumber(c))))
    .patch("/projects/:id/tasks/:n", json(patchInput), async (c) => {
      const [id, number, body] = [projectId(c), taskNumber(c), c.req.valid("json")]
      const task = await updateTask(db, id, number, body)
      emit(c, id, Object.keys(body).every((k) => k === "assigneeId") ? "assign" : "edit", number)
      return c.json(task)
    })
    .post("/projects/:id/tasks/:n/move", json(moveInput), async (c) => {
      const [id, number] = [projectId(c), taskNumber(c)]
      const moved = await moveTask(db, id, number, c.req.valid("json"), { userId: c.get("user").id })
      emit(c, id, "move", number)
      return c.json(moved)
    })
    .post("/projects/:id/tasks/:n/archive", async (c) => {
      const [id, number] = [projectId(c), taskNumber(c)]
      await archiveTask(db, id, number)
      emit(c, id, "archive", number)
      return c.body(null, 204)
    })
    .post("/projects/:id/tasks/:n/restore", async (c) => {
      const [id, number] = [projectId(c), taskNumber(c)]
      await restoreTask(db, id, number)
      emit(c, id, "restore", number)
      return c.body(null, 204)
    })
    .delete("/projects/:id/tasks/:n", async (c) => {
      const [id, number] = [projectId(c), taskNumber(c)]
      await deleteTask(db, id, number)
      emit(c, id, "delete", number)
      return c.body(null, 204)
    })

  const app = new Hono()
  app.use(async (c, next) => {
    await next()
    c.header("Content-Security-Policy", CSP)
    c.header("X-Content-Type-Options", "nosniff")
    c.header("Referrer-Policy", "same-origin")
    if (!c.req.path.startsWith("/assets/") && !c.res.headers.has("Cache-Control"))
      c.header("Cache-Control", "no-store")
  })
  // Same idea as Go's http.CrossOriginProtection: browsers send Sec-Fetch-Site; older ones send Origin.
  app.use("/api/*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const site = c.req.header("sec-fetch-site")
      const origin = c.req.header("origin")
      const crossSite = site
        ? site !== "same-origin" && site !== "none"
        : origin !== undefined && new URL(origin).host !== c.req.header("host")
      if (crossSite) throw new AppError(403, "cross_origin", "Requisição de outra origem bloqueada")
    }
    await next()
  })
  app.get("/healthz", async (c) => {
    await db.execute(sql`select 1`)
    return c.text("ok\n")
  })
  const routes = app.route("/api", api)
  app.all("/api/*", () => {
    throw new AppError(404, "not_found", "Rota não encontrada")
  })
  if (staticDir) {
    app.use("/assets/*", async (c, next) => {
      await next()
      c.header("Cache-Control", "public, max-age=31536000, immutable")
    })
    app.use("*", serveStatic({ root: staticDir }))
    // SPA fallback: client-side routes like /p/1 and /p/1/t/3 get index.html.
    app.get("*", serveStatic({ path: `${staticDir}/index.html` }))
  }

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status)
    }
    if (error instanceof HTTPException && error.status < 500) {
      return c.json({ error: { code: "bad_request", message: error.message } }, error.status)
    }
    console.error(error)
    return c.json({ error: { code: "internal", message: "Erro interno do servidor" } }, 500)
  })
  return routes
}

export type AppType = ReturnType<typeof createApp>
