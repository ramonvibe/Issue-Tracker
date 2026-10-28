import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { api, unwrap } from "./api.ts"
import { InviteButton } from "./header-actions.tsx"
import { ErrorText, inputClass } from "./ui.tsx"

export function ProjectsPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => unwrap(api.projects.$get()) })
  const create = useMutation({
    mutationFn: (name: string) => unwrap(api.projects.$post({ json: { name } })),
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] })
      navigate({ to: "/p/$id", params: { id: String(project.id) } })
    },
  })

  return (
    <main className="mx-auto grid max-w-3xl gap-8 px-4 py-10">
      <div className="grid animate-fade-up gap-1">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Projetos</h1>
          <InviteButton />
        </div>
        <p className="text-sm text-muted">Escolha um quadro ou crie um novo.</p>
      </div>
      <form
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          const input = e.currentTarget.elements.namedItem("name") as HTMLInputElement
          if (input.value.trim()) create.mutate(input.value)
        }}
      >
        <input
          name="name"
          aria-label="Novo projeto"
          placeholder="Novo projeto… nome e Enter"
          maxLength={80}
          autoComplete="off"
          disabled={create.isPending}
          className={`${inputClass} h-11 rounded-xl px-4 shadow-card`}
        />
        <ErrorText error={create.error} />
      </form>
      <ul className="grid gap-3 sm:grid-cols-2">
        {projects.data?.map((p) => (
          <li key={p.id} className="animate-fade-up">
            <Link
              to="/p/$id"
              params={{ id: String(p.id) }}
              className="group flex h-full items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-5 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-float"
            >
              <span className="text-base font-semibold">{p.name}</span>
              <span
                aria-hidden="true"
                className="text-muted transition-transform duration-200 group-hover:translate-x-1 group-hover:text-accent"
              >
                →
              </span>
            </Link>
          </li>
        ))}
        {projects.data?.length === 0 && <li className="text-sm text-muted">Nenhum projeto ainda.</li>}
      </ul>
    </main>
  )
}
