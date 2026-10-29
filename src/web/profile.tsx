import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, clientId, unwrap } from "./api.ts"
import { Avatar } from "./people.tsx"
import { Button, ErrorText, Field, Popover } from "./ui.tsx"

const AVATAR_MAX_BYTES = 5 * 1024 * 1024
const AVATAR_TYPES = "image/png,image/jpeg,image/gif,image/webp"

// The header avatar opens the profile: photo (R47), name and handle (the @ people type to mention me).
export function ProfileMenu({
  me,
}: {
  me: { id: number; name: string; handle: string; avatar: number | null }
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
        <form
          className="grid w-72 gap-3 p-2"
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
      )}
    </Popover>
  )
}
