import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BoardPage } from "./board.tsx"
import { InvitePage } from "./invite.tsx"
import { AuthedLayout, LoginPage } from "./login.tsx"
import { MetricsPage } from "./metrics-route.tsx"
import { OverviewPage } from "./overview-page.tsx"
import { ForgotPasswordPage, ResetPasswordPage } from "./password-reset.tsx"
import { ProjectsPage } from "./projects.tsx"
import { boardSearch, metricsSearch } from "./search.ts"
import "./styles.css"

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } })

const root = createRootRoute({ component: Outlet })
const login = createRoute({ getParentRoute: () => root, path: "/login", component: LoginPage })
const invite = createRoute({ getParentRoute: () => root, path: "/convite/$token", component: InvitePage })
const forgot = createRoute({ getParentRoute: () => root, path: "/esqueci", component: ForgotPasswordPage })
const reset = createRoute({
  getParentRoute: () => root,
  path: "/redefinir/$token",
  component: ResetPasswordPage,
})
const authed = createRoute({ getParentRoute: () => root, id: "authed", component: AuthedLayout })
const projects = createRoute({ getParentRoute: () => authed, path: "/", component: ProjectsPage })
// The task panel (/p/$id/t/$n) is a child route that renders nothing itself: BoardPage reads the param and draws the drawer.
const board = createRoute({
  getParentRoute: () => authed,
  path: "p/$id",
  validateSearch: boardSearch,
  component: BoardPage,
})
const panel = createRoute({ getParentRoute: () => board, path: "t/$n" })
// R43: the two cross-project pages.
const allTasks = createRoute({
  getParentRoute: () => authed,
  path: "tasks",
  component: () => <OverviewPage mine={false} />,
})
const myTasks = createRoute({
  getParentRoute: () => authed,
  path: "minhas",
  component: () => <OverviewPage mine />,
})
const metrics = createRoute({
  getParentRoute: () => authed,
  path: "p/$id/metricas",
  validateSearch: metricsSearch,
  component: MetricsPage,
})

const router = createRouter({
  routeTree: root.addChildren([
    login,
    invite,
    forgot,
    reset,
    authed.addChildren([projects, allTasks, myTasks, board.addChildren([panel]), metrics]),
  ]),
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

// Hide the CSS boot loader once the first route is on screen, then drop it after its fade-out.
const unsubscribe = router.subscribe("onRendered", () => {
  unsubscribe()
  const boot = document.getElementById("boot")
  boot?.classList.add("out")
  setTimeout(() => boot?.remove(), 300)
})

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
