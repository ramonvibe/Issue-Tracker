import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, unwrap } from "./api.ts"
import { Avatar } from "./people.tsx"
import { Button, ErrorText, Field, Popover } from "./ui.tsx"

// The header avatar opens the profile: name and handle (the @ people type to mention me).
export function ProfileMenu({ me }: { me: { id: number; name: string; handle: string } }) {
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: (json: { name: string; handle: string }) => unwrap(api.me.$patch({ json })),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["me"] }),
        queryClient.invalidateQueries({ queryKey: ["users"] }),
      ]),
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
