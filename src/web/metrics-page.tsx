import { formatBusiness, formatDuration } from "../shared/format.ts"

// Shape returned by GET /api/projects/:id/metrics (src/server/metrics-query.ts).
type Summary = { median: number | null; p85: number | null; count: number }
export type MetricsData = {
  wip: number
  leadTime: Summary
  cycleTime: Summary
  throughput: { week: string; count: number }[]
  perVersion: { versionId: number; name: string; count: number }[]
  filters: { version: number | "all"; person: number | "none" | "all" }
  ghostsInMetrics: boolean
  versions: { id: number; name: string; current: boolean }[]
}
export type Person = { id: number; name: string }

const selectClass =
  "h-9 rounded-lg border border-border bg-surface px-2.5 text-sm text-text shadow-card focus-visible:border-accent"
const weekLabel = (week: string) => `${week.slice(8, 10)}/${week.slice(5, 7)}`

export function MetricsView(props: {
  data: MetricsData
  people: Person[]
  onFilter: (filters: { v?: number | "all"; p?: number | "none" | "all" }) => void
}) {
  const { data } = props
  const version = data.versions.find((v) => v.id === data.filters.version)
  return (
    <div className="grid gap-4">
      {/* R29: filters in one row above the charts; they live in the URL. */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-muted">
          Versão
          <select
            className={selectClass}
            value={String(data.filters.version)}
            onChange={(e) => props.onFilter({ v: e.target.value === "all" ? "all" : Number(e.target.value) })}
          >
            {data.versions
              .slice()
              .reverse()
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.current ? " (atual)" : ""}
                </option>
              ))}
            <option value="all">Todas</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          Pessoa
          <select
            className={selectClass}
            value={String(data.filters.person)}
            onChange={(e) => {
              const value = e.target.value
              props.onFilter({ p: value === "all" || value === "none" ? value : Number(value) })
            }}
          >
            <option value="all">Todas</option>
            {props.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="none">Sem responsável</option>
          </select>
        </label>
        {!data.ghostsInMetrics && (
          <span className="text-xs text-muted">Fantasmas fora das métricas (configurações do projeto)</span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile
          label="WIP atual"
          value={String(data.wip)}
          note="tasks em Fazendo agora · não filtra por versão"
        />
        <DurationTile
          label="Lead time"
          summary={data.leadTime}
          format={formatDuration}
          note="da criação à conclusão, tempo corrido"
        />
        <DurationTile
          label="Cycle time"
          summary={data.cycleTime}
          format={formatBusiness}
          note="tempo em Fazendo, só em horário comercial (seg–sex, 8h30–18h)"
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Bars
          title="Throughput"
          subtitle={`tasks concluídas por semana${version ? ` · ${version.name}` : ""}`}
          unit="semana de"
          bars={data.throughput.map((w) => ({ key: w.week, label: weekLabel(w.week), value: w.count }))}
          labelEvery={3}
        />
        <Bars
          title="Concluídas por versão"
          subtitle="todas as versões · respeita o filtro de pessoa"
          unit="versão"
          // shortcut: shows the 12 most recent versions; add scrolling if projects outgrow that.
          bars={data.perVersion.slice(-12).map((v) => ({
            key: String(v.versionId),
            label: v.name,
            value: v.count,
            strong: v.versionId === data.filters.version,
          }))}
          labelEvery={1}
        />
      </div>
    </div>
  )
}

function Tile(props: { label: string; value: string; detail?: string; note: string }) {
  return (
    <section className="grid gap-1 rounded-2xl border border-border bg-surface p-4 shadow-card">
      <h2 className="text-sm text-muted">{props.label}</h2>
      <p className="text-3xl font-semibold tracking-tight tabular-nums">{props.value}</p>
      {props.detail && <p className="text-sm tabular-nums text-text">{props.detail}</p>}
      <p className="text-xs text-muted">{props.note}</p>
    </section>
  )
}

function DurationTile(props: {
  label: string
  summary: Summary
  format: (ms: number | null) => string
  note: string
}) {
  const { median, p85, count } = props.summary
  return (
    <Tile
      label={`${props.label} (mediana)`}
      value={props.format(median)}
      // p85 in plain words: 85% of the tasks took at most this long.
      detail={
        count ? `85% em até ${props.format(p85)} · ${count} ${count === 1 ? "task" : "tasks"}` : undefined
      }
      note={props.note}
    />
  )
}

type Bar = { key: string; label: string; value: number; strong?: boolean }

// Single-series bar chart in plain HTML: one hue, 4px rounded tops on the baseline, 2px gaps,
// a tooltip per bar on hover/focus and a table view for screen readers and exact values.
function Bars(props: { title: string; subtitle: string; unit: string; bars: Bar[]; labelEvery: number }) {
  const max = Math.max(1, ...props.bars.map((b) => b.value))
  const empty = props.bars.every((b) => b.value === 0)
  return (
    <figure className="grid gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
      <figcaption>
        <h2 className="text-sm font-medium">{props.title}</h2>
        <p className="text-xs text-muted">{props.subtitle}</p>
      </figcaption>
      {empty ? (
        <p className="grid h-40 place-items-center text-sm text-muted">— sem conclusões no período</p>
      ) : (
        <div aria-hidden="true">
          <div className="relative flex h-40 items-end gap-[2px] border-b border-border">
            <span className="absolute -top-1 left-0 text-[0.65rem] tabular-nums text-muted">{max}</span>
            {props.bars.map((b) => (
              <div key={b.key} className="group relative flex h-full flex-1 items-end justify-center pt-4">
                <div
                  className={`w-full max-w-10 rounded-t-[4px] bg-[var(--st-done)] transition-[height,opacity] duration-300 group-hover:opacity-80 ${b.strong ? "" : "opacity-90"}`}
                  style={{ height: `${(b.value / max) * 100}%` }}
                />
                <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-xs text-text shadow-float group-hover:block">
                  {props.unit} {b.label}: <strong className="tabular-nums">{b.value}</strong>
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-[2px]">
            {props.bars.map((b, i) => (
              <span
                key={b.key}
                className={`flex-1 truncate text-center text-[0.65rem] tabular-nums ${b.strong ? "font-semibold text-text" : "text-muted"}`}
              >
                {(props.bars.length - 1 - i) % props.labelEvery === 0 ? b.label : ""}
              </span>
            ))}
          </div>
        </div>
      )}
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Ver tabela</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead>
            <tr className="text-left">
              <th className="font-medium">{props.unit}</th>
              <th className="text-right font-medium">tasks</th>
            </tr>
          </thead>
          <tbody>
            {props.bars.map((b) => (
              <tr key={b.key} className="text-text">
                <td>{b.label}</td>
                <td className="text-right">{b.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
