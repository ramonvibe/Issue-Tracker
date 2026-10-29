import { serve } from "@hono/node-server"
import { createTransport } from "nodemailer"
import { createApp } from "./app.ts"
import { connect, migrateDb } from "./db.ts"
import type { Mailer } from "./password-reset.ts"

const port = Number(process.env.PORT ?? 8080)
const baseUrl = process.env.BASE_URL ?? `http://localhost:${port}`
const db = connect(process.env.DATABASE_URL ?? "postgres://horizonte:horizonte@127.0.0.1:5434/horizonte")

// R48: SMTP_URL (e.g. smtps://user:pass@smtp.example.com:465) turns on "Esqueci minha senha". MAIL_LOG=true
// prints the emails instead, for local development. With neither, the feature is off.
function mailer(): Mailer | undefined {
  const from = process.env.MAIL_FROM || `Motion <no-reply@${new URL(baseUrl).hostname}>`
  if (process.env.SMTP_URL) {
    const transport = createTransport(process.env.SMTP_URL)
    return async (mail) => {
      await transport.sendMail({ from, ...mail })
    }
  }
  if (process.env.MAIL_LOG === "true")
    return async (mail) => console.log(`[mail] to ${mail.to}\n${mail.text}`)
  return undefined
}

await migrateDb(db)
const app = createApp({
  db,
  secureCookies: process.env.SECURE_COOKIES
    ? process.env.SECURE_COOKIES === "true"
    : baseUrl.startsWith("https://"),
  staticDir: process.env.STATIC_DIR ?? "dist/web",
  mailer: mailer(),
  trustProxy: process.env.TRUST_PROXY === "true",
  baseUrl,
})
const server = serve({ fetch: app.fetch, port }, () => console.log(`motion ready on ${baseUrl}`))

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => db.$client.end().then(() => process.exit(0))))
}
