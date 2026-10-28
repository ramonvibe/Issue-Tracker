import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { useEffect } from "react"
import { api, unwrap } from "./api.ts"
import type { Board } from "./board-cache.ts"
import { useProjectEvents } from "./events.ts"
import { ProjectSettings } from "./header-actions.tsx"
import { MetricsView } from "./metrics-page.tsx"
import { useUsers } from "./people.tsx"
import { ProjectHeader } from "./project-header.tsx"
import { useTaskMutations } from "./tasks.ts"
import { ErrorText, Loader } from "./ui.tsx"

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

// R27–R30: the dashboard. Filters live in the URL; every project event refetches it (realtime).
export function MetricsPage() {
  const projectId = Number(useParams({ strict: false }).id)
  const { v, p } = useSearch({ strict: false })
  const navigate = useNavigate()
  const users = useUsers().data ?? []
  useProjectEvents(projectId)
  // The header needs the project name and the ghosts flag; the board query (current view) already has both.
  const project = useQuery<Board>({
    queryKey: ["board", projectId, "current"],
    queryFn: () => unwrap(api.projects[":id"].board.$get({ param: { id: String(projectId) }, query: {} })),
  })
  const mutations = useTaskMutations(projectId)
  const metrics = useQuery({
    queryKey: ["metrics", projectId, v ?? "current", p ?? "all"],
    queryFn: () =>
      unwrap(
        api.projects[":id"].metrics.$get({
          param: { id: String(projectId) },
          query: {
            ...(v === undefined ? {} : { v: String(v) }),
            ...(p === undefined ? {} : { p: String(p) }),
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key !== "m" || isTyping(e.target)) return
      e.preventDefault()
      navigate({ to: "/p/$id", params: { id: String(projectId) } })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  return (
    <main className="flex flex-col gap-4 p-4 md:px-6">
      <ProjectHeader projectId={projectId} name={project.data?.project.name ?? "…"} active="metrics">
        {project.data && (
          <ProjectSettings
            name={project.data.project.name}
            ghostsInMetrics={project.data.project.ghostsInMetrics}
            onSave={(patch) => mutations.project.mutateAsync(patch)}
          />
        )}
      </ProjectHeader>
      <ErrorText error={metrics.error} />
      {metrics.data ? (
        <MetricsView
          data={metrics.data}
          people={users}
          onFilter={(filters) =>
            navigate({ to: ".", search: (prev) => ({ ...prev, ...filters }), replace: true })
          }
        />
      ) : (
        !metrics.error && <Loader />
      )}
    </main>
  )
}
