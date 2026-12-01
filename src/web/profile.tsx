import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { api, clientId, unwrap } from "./api.ts"
import { Avatar, useUsers } from "./people.tsx"
import { Button, ErrorText, Field, inputClass, Popover } from "./ui.tsx"

const AVATAR_MAX_BYTES = 5 * 1024 * 1024
const AVATAR_TYPES = "image/png,image/jpeg,image/gif,image/webp"

// The header avatar opens the profile: photo (R47), name and handle (the @ people type to mention me).
export function ProfileMenu({
  me,
}: {
  me: { id: number; name: string; handle: string; avatar: number | null; role: "admin" | "member" }
}) {
  const queryClient = useQueryClient()
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["me"] }),
      queryClient.invalidateQueries({ queryKey: ["users"] }),
    ])
  const save = useMutation({
    mutationFn: (json: { name: string; handle: string }) => unwrap(api.me.$patch({ json })),
    onSuccess: refresh,
  })
  // The file goes up as the raw request body; the server decides the type from its bytes.
  const photo = useMutation({
    mutationFn: (file: File | null) => {
      if (file && file.size > AVATAR_MAX_BYTES) throw new Error("A foto deve ter até 5 MB")
      return unwrap(
        fetch("/api/me/avatar", {
          method: file ? "PUT" : "DELETE",
          body: file,
          headers: { "X-Client-Id": clientId },
        }),
      )
    },
    onSuccess: refresh,
  })
  return (
    <Popover
      label="Perfil"
      align="right"
      trigger={(p) => (
        <button type="button" aria-label="Perfil" title={me.name} className="rounded-full" {...p}>
          <Avatar user={me} size={28} />
        </button>
      )}
    >
      {(close) => (
        <div className="grid w-72 gap-1 p-2">
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget.elements
              const value = (name: string) => (form.namedItem(name) as HTMLInputElement).value
              save.mutate({ name: value("name"), handle: value("handle") }, { onSuccess: close })
            }}
          >
            <div className="flex items-center gap-3">
              <Avatar user={me} size={56} />
              <div className="grid gap-1.5">
                <label className="cursor-pointer text-sm font-medium underline-offset-2 hover:underline has-[:focus-visible]:underline">
                  {photo.isPending ? "Enviando…" : me.avatar ? "Trocar foto" : "Adicionar foto"}
                  <input
                    type="file"
                    accept={AVATAR_TYPES}
                    className="sr-only"
                    disabled={photo.isPending}
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0]
                      e.currentTarget.value = ""
                      if (file) photo.mutate(file)
                    }}
                  />
                </label>
                {me.avatar ? (
                  <button
                    type="button"
                    className="justify-self-start text-sm text-muted underline-offset-2 hover:underline"
                    disabled={photo.isPending}
                    onClick={() => photo.mutate(null)}
                  >
                    Remover foto
                  </button>
                ) : null}
                <span className="text-xs text-muted">PNG, JPEG, GIF ou WebP, até 5 MB</span>
              </div>
            </div>
            <ErrorText error={photo.error} />
            <Field label="Nome" name="name" defaultValue={me.name} required maxLength={120} autoFocus />
            <Field
              label="Handle (@)"
              name="handle"
              defaultValue={me.handle}
              required
              maxLength={30}
              autoCapitalize="none"
              spellCheck={false}
            />
            <ErrorText error={save.error} />
            <Button type="submit" disabled={save.isPending}>
              Salvar
            </Button>
          </form>
          <OwnPassword />
          {me.role === "admin" && <AdminPassword meId={me.id} />}
        </div>
      )}
    </Popover>
  )
}

const disclosure = "border-t border-border pt-3 mt-2"
const summary = "cursor-pointer text-sm font-medium"
const passwordHint = "Mínimo de 12 caracteres"

// The password field's own value, cleared after a successful save.
function usePasswordForm<T>(send: (form: HTMLFormElement) => Promise<T>) {
  const [done, setDone] = useState(false)
  const mutation = useMutation({ mutationFn: send })
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    setDone(false)
    mutation.mutate(form, {
      onSuccess: () => {
        form.reset()
        setDone(true)
      },
    })
  }
  return { mutation, done, onSubmit }
}
const value = (form: HTMLFormElement, name: string) =>
  (form.elements.namedItem(name) as HTMLInputElement).value

function OwnPassword() {
  const { mutation, done, onSubmit } = usePasswordForm((form) =>
    unwrap(
      api.me.password.$put({ json: { current: value(form, "current"), password: value(form, "password") } }),
    ),
  )
  return (
    <details className={disclosure}>
      <summary className={summary}>Trocar minha senha</summary>
      <form className="mt-3 grid gap-3" onSubmit={onSubmit}>
        <Field label="Senha atual" name="current" type="password" autoComplete="current-password" required />
        <Field
          label="Nova senha"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={256}
          required
          title={passwordHint}
        />
        <ErrorText error={mutation.error} />
        {done && (
          <p role="status" className="text-sm text-muted">
            Senha trocada. Outras sessões foram encerradas.
          </p>
        )}
        <Button type="submit" disabled={mutation.isPending}>
          Trocar senha
        </Button>
      </form>
    </details>
  )
}

// Admins set a password for someone who forgot theirs (works without email) and tell it to them.
function AdminPassword({ meId }: { meId: number }) {
  const users = useUsers()
  const { mutation, done, onSubmit } = usePasswordForm((form) =>
    unwrap(
      api.users[":id"].password.$put({
        param: { id: value(form, "user") },
        json: { password: value(form, "password") },
      }),
    ),
  )
  return (
    <details className={disclosure}>
      <summary className={summary}>Redefinir senha de alguém</summary>
      <form className="mt-3 grid gap-3" onSubmit={onSubmit}>
        <label className="grid gap-1.5 text-sm">
          <span className="text-xs font-medium text-muted">Pessoa</span>
          <select name="user" required className={inputClass} defaultValue="">
            <option value="" disabled>
              Escolha…
            </option>
            {users.data
              ?.filter((u) => u.id !== meId)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} (@{u.handle})
                </option>
              ))}
          </select>
        </label>
        <Field
          label="Nova senha"
          name="password"
          type="text"
          autoComplete="off"
          spellCheck={false}
          minLength={12}
          maxLength={256}
          required
          title={passwordHint}
        />
        <ErrorText error={mutation.error} />
        {done && (
          <p role="status" className="text-sm text-muted">
            Senha redefinida. Passe a nova senha para a pessoa; as sessões dela foram encerradas.
          </p>
        )}
        <Button type="submit" disabled={mutation.isPending}>
          Redefinir
        </Button>
      </form>
    </details>
  )
}
