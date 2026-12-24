// What readers reported through "Suggest a correction".
//
//   npm run stack:corrections                       # open ones, oldest first
//   npm run stack:corrections -- accept 12          # after fixing the data
//   npm run stack:corrections -- reject 13
import { closeDb } from "../lib/db";
import { closeCorrection, CORRECTION_REASONS, listCorrections } from "../lib/stack/corrections";

async function main() {
  const [command = "list", id] = process.argv.slice(2);
  if (command === "list") {
    const rows = await listCorrections();
    for (const row of rows) console.log(`#${row.id}  ${row.created_at.toISOString().slice(0, 10)}  ${row.kind} "${row.name ?? "deleted"}" (${row.entity_id})  ${CORRECTION_REASONS[row.reason] ?? row.reason}\n    ${row.message.replace(/\s+/g, " ")}${row.source_url ? `\n    ${row.source_url}` : ""}`);
    console.log(`${rows.length} open`);
  } else if ((command === "accept" || command === "reject") && /^\d+$/.test(id ?? "")) {
    console.log(await closeCorrection(Number(id), command === "accept" ? "accepted" : "rejected") ? `#${id} closed` : `#${id} is not an open correction`);
  } else throw new Error("Use: list, accept <id> or reject <id>");
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(closeDb);
