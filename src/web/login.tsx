import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, Navigate, Outlet, useNavigate } from "@tanstack/react-router"
import type { FormEvent } from "react"
import { ApiError, api, unwrap } from "./api.ts"
import { SpaceBackground } from "./effects/space-background.tsx"
import { ProfileMenu } from "./profile.tsx"
import { ThemeToggle } from "./theme.tsx"
import { Button, ErrorText, Field, Logo } from "./ui.tsx"

const fields = (e: FormEvent<HTMLFormElement>) =>
  Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>

export function LoginPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setup = useQuery({ queryKey: ["setup"], queryFn: () => unwrap(api.setup.$get()) })
  const submit = useMutation({
    mutationFn: (form: Record<string, string>) =>
      setup.data?.needed
        ? unwrap(
            api.setup.$post({
              json: { name: form.name ?? "", email: form.email ?? "", password: form.password ?? "" },
            }),
          )
        : unwrap(api.session.$post({ json: { email: form.email ?? "", password: form.password ?? "" } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      navigate({ to: "/" })
    },
  })
  if (!setup.data) return null
  const needed = setup.data.needed

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <SpaceBackground />
      <ThemeToggle className="fixed top-3 right-3" />
      <div className="grid w-full max-w-sm animate-fade-up gap-6">
        <div className="grid justify-items-center gap-2 text-center">
          <Logo size={32} />
          <p className="text-sm text-muted">Crie, mova, entregue.</p>
        </div>
        <form
          className="pane grid gap-4 rounded-2xl p-6"
          onSubmit={(e) => {
            e.preventDefault()
            submit.mutate(fields(e))
          }}
        >
          <h1 className="text-base font-semibold">{needed ? "Criar conta de administrador" : "Entrar"}</h1>
          {needed && <Field label="Nome" name="name" required autoComplete="name" />}
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          <Field
            label="Senha"
            name="password"
            type="password"
            required
            minLength={needed ? 12 : undefined}
            autoComplete={needed ? "new-password" : "current-password"}
          />
          <ErrorText error={submit.error} />
          <Button type="submit" disabled={submit.isPending} className="mt-1 w-full">
            {needed ? "Criar e entrar" : "Entrar"}
          </Button>
          {!needed && setup.data.passwordReset && (
            <Link to="/esqueci" className="justify-self-center text-sm text-muted hover:text-text">
              Esqueci minha senha
            </Link>
          )}
        </form>
      </div>
    </main>
  )
}

const navLink = (active: boolean) =>
  `rounded-md px-2 py-1 text-sm whitespace-nowrap transition ${active ? "bg-surface-2 font-medium text-text" : "text-muted hover:text-text"}`

export function AuthedLayout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const me = useQuery({ queryKey: ["me"], queryFn: () => unwrap(api.me.$get()) })
  const logout = useMutation({
    mutationFn: () => unwrap(api.session.$delete()),
    onSuccess: () => {
      queryClient.clear()
      navigate({ to: "/login" })
    },
  })
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" />
  if (!me.data) return <ErrorText error={me.error} />

  return (
    <div className="min-h-dvh">
      <SpaceBackground />
      <header className="relative z-20 flex h-12 items-center justify-between gap-2 border-border border-b bg-transparent px-3 sm:gap-4 sm:px-4">
        <Link to="/" aria-label="Motion" className="rounded-md">
          <Logo markOnlyOnPhone />
        </Link>
        {/* R43: short labels on phones keep the header on one line at 390px. */}
        <nav aria-label="Páginas" className="flex items-center gap-0.5">
          {[
            { to: "/", full: "Projetos", short: "Projetos" },
            { to: "/tasks", full: "Todas as tasks", short: "Todas" },
            { to: "/minhas", full: "Minhas tasks", short: "Minhas" },
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: true }}
              aria-label={item.full}
              activeProps={{ "aria-current": "page", className: navLink(true) }}
              inactiveProps={{ className: navLink(false) }}
            >
              <span className="sm:hidden">{item.short}</span>
              <span className="max-sm:hidden">{item.full}</span>
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 text-sm">
          <ThemeToggle />
          <ProfileMenu me={me.data} />
          <span className="hidden text-muted sm:inline">{me.data.name}</span>
          <Button variant="ghost" className="h-8 px-2.5" onClick={() => logout.mutate()}>
            Sair
          </Button>
        </div>
      </header>
      <Outlet />
    </div>
  )
}
