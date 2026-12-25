import { buildApp } from "./app.ts";
import { config } from "./config.ts";
import { openDatabase } from "./db.ts";

// With no DATABASE_URL the server keeps its data in ./.data, so it runs on a laptop with nothing installed.
const db = await openDatabase(config.databaseUrl, config.databaseUrl ? undefined : "./.data.nosync");
const app = await buildApp(db, { logger: true });

await app.listen({ port: config.port, host: "0.0.0.0" });
app.log.info(`writer: ${config.writer.enabled ? config.writer.model : "built-in scripts (no Claude key)"}`);
app.log.info(`voice: ${config.voice.apiKey ? config.voice.model : "off (no ElevenLabs key)"}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await app.close();
    await db.close();
    process.exit(0);
  });
}
