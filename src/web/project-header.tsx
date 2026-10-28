import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { InviteButton } from "./header-actions.tsx"

const tab = (active: boolean) =>
  `rounded-md px-2.5 py-1 text-sm transition ${active ? "bg-surface-2 font-medium text-text" : "text-muted hover:text-text"}`

// Shared by the board and the metrics page: breadcrumb, Board | Métricas tabs and the people actions.
// `children` are the extra buttons (Cemitério, settings); the shortcut `m` toggles the tabs (see both pages).
export function ProjectHeader(props: {
  projectId: number
  name: string
  active: "board" | "metrics"
  legend?: ReactNode
  children?: ReactNode
}) {
  const id = String(props.projectId)
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex items-center gap-2.5">
        <Link to="/" className="text-sm text-muted hover:text-text">
          Projetos
        </Link>
        <span aria-hidden="true" className="text-muted/50">
          /
        </span>
        <h1 className="text-base font-semibold">{props.name}</h1>
        <nav aria-label="Seções do projeto" className="ml-2 flex items-center gap-0.5">
          <Link
            to="/p/$id"
            params={{ id }}
            activeOptions={{ exact: true }}
            aria-current={props.active === "board" ? "page" : undefined}
            className={tab(props.active === "board")}
          >
            Board
          </Link>
          <Link
            to="/p/$id/metricas"
            params={{ id }}
            aria-current={props.active === "metrics" ? "page" : undefined}
            className={tab(props.active === "metrics")}
          >
            Métricas
          </Link>
        </nav>
      </div>
      {props.legend}
      <div className="ml-auto flex items-center gap-1">
        <InviteButton />
        {props.children}
      </div>
    </div>
  )
}
