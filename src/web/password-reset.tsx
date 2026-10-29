import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { api, unwrap } from "./api.ts"
import { SpaceBackground } from "./effects/space-background.tsx"
import { Button, ErrorText, Field, Logo } from "./ui.tsx"

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <SpaceBackground />
      <div className="grid w-full max-w-sm animate-fade-up gap-6">
        <div className="grid justify-items-center gap-2 text-center">
          <Logo size={32} />
        </div>
        {children}
        <Link to="/login" className="justify-self-center text-sm text-muted hover:text-text">
          Voltar para a entrada
        </Link>
      </div>
    </main>
  )
}

// R48: /esqueci. One field; the answer is the same whether the email exists or not.
export function ForgotPasswordPage() {
  const request = useMutation({
    mutationFn: (email: string) => unwrap(api["password-resets"].$post({ json: { email } })),
  })
  return (
    <Shell>
      {request.isSuccess ? (
        <div role="status" className="pane grid gap-2 rounded-2xl p-6">
          <h1 className="text-base font-semibold">Confira seu email</h1>
          <p className="text-sm text-muted">
            Se houver uma conta com esse email, enviamos um link para criar uma nova senha. Ele vale por 1
            hora.
          </p>
        </div>
      ) : (
        <form
          className="pane grid gap-4 rounded-2xl p-6"
          onSubmit={(e) => {
            e.preventDefault()
            request.mutate(String(new FormData(e.currentTarget).get("email")))
          }}
        >
          <h1 className="text-base font-semibold">Esqueci minha senha</h1>
          <Field label="Email" name="email" type="email" required autoComplete="email" autoFocus />
          <ErrorText error={request.error} />
          <Button type="submit" disabled={request.isPending} className="mt-1 w-full">
            Enviar link
          </Button>
        </form>
      )}
    </Shell>
  )
}

// R48: /redefinir/<token>. New password, then straight in.
export function ResetPasswordPage() {
  const { token = "" } = useParams({ strict: false })
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const check = useQuery({
    queryKey: ["password-reset", token],
    queryFn: () => unwrap(api["password-resets"][":token"].$get({ param: { token } })),
  })
  const reset = useMutation({
    mutationFn: (password: string) =>
      unwrap(api["password-resets"][":token"].$post({ param: { token }, json: { password } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      navigate({ to: "/" })
    },
  })
  if (check.isPending) return null
  return (
    <Shell>
      {check.error ? (
        <div className="pane grid gap-3 rounded-2xl p-6">
          <ErrorText error={check.error} />
        </div>
      ) : (
        <form
          className="pane grid gap-4 rounded-2xl p-6"
          onSubmit={(e) => {
            e.preventDefault()
            reset.mutate(String(new FormData(e.currentTarget).get("password")))
          }}
        >
          <h1 className="text-base font-semibold">Nova senha</h1>
          <Field
            label="Nova senha"
            name="password"
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
            autoFocus
          />
          <ErrorText error={reset.error} />
          <Button type="submit" disabled={reset.isPending} className="mt-1 w-full">
            Salvar e entrar
          </Button>
        </form>
      )}
    </Shell>
  )
}
