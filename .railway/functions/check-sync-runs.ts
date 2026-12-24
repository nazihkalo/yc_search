
import { Hono } from "hono";

const app = new Hono();

app.get("/", async (c) => {
  const dbUrl = Bun.env.DATABASE_URL;

  if (!dbUrl) {
    return c.json({ error: "DATABASE_URL not set" }, 500);
  }

  try {
    const db = await Bun.sql(dbUrl);

    const result = await db.query(`
      SELECT id, trigger, status, started_at, finished_at, yc_total, yc_inserted, yc_updated, yc_unchanged, error 
      FROM sync_runs 
      ORDER BY started_at DESC 
      LIMIT 10
    `);

    await db.close();

    return c.json({
      count: result.length,
      runs: result,
    });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      500
    );
  }
});

export default app;
