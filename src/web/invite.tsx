import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams } from "@tanstack/react-router"
import { api, unwrap } from "./api.ts"
import { Button, ErrorText, Field, Logo } from "./ui.tsx"

// R34: /convite/<token>. Name, email and password create the member, burn the invite and log in.
export function InvitePage() {
  const { token = "" } = useParams({ strict: false })
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const check = useQuery({
    queryKey: ["invite", token],
    queryFn: () => unwrap(api.invites[":token"].$get({ param: { token } })),
  })
  const accept = useMutation({
    mutationFn: (json: { name: string; email: string; password: string }) =>
      unwrap(api.invites[":token"].$post({ param: { token }, json })),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      navigate({ to: "/" })
    },
  })
  if (check.isPending) return null
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="grid w-full max-w-sm animate-fade-up gap-6">
        <div className="grid justify-items-center gap-2 text-center">
          <Logo size={32} />
          <p className="text-sm text-muted">Você foi convidado. Crie sua conta para entrar.</p>
        </div>
        {check.error ? (
          <div className="grid gap-3 rounded-2xl border border-border bg-surface p-6 shadow-float">
            <ErrorText error={check.error} />
          </div>
        ) : (
          <form
            className="grid gap-4 rounded-2xl border border-border bg-surface p-6 shadow-float"
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              accept.mutate({
                name: String(form.get("name")),
                email: String(form.get("email")),
                password: String(form.get("password")),
              })
            }}
          >
            <h1 className="text-base font-semibold">Criar conta</h1>
            <Field label="Nome" name="name" required autoComplete="name" autoFocus />
            <Field label="Email" name="email" type="email" required autoComplete="email" />
            <Field
              label="Senha"
              name="password"
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
            />
            <ErrorText error={accept.error} />
            <Button type="submit" disabled={accept.isPending} className="mt-1 w-full">
              Criar e entrar
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}
