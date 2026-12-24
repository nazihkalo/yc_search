import type { Cohort } from "../../../lib/stack/queries";
import type { Group } from "../../../lib/stack/finder";

/** The form fields that say which companies to look at. */
export function GroupFields({ group, cohorts }: { group: Group; cohorts: Cohort[] }) {
  const options = (kind: Cohort["kind"]) => cohorts.filter((cohort) => cohort.kind === kind && cohort.id !== "all").map((cohort) => <option key={cohort.id} value={cohort.id}>{cohort.label}</option>);
  const picked = cohorts.find((cohort) => cohort.id === group.sector && cohort.kind === "tool");
  return (
    <>
      <label><span>Sector</span><select name="sector" defaultValue={group.sector}><option value="">Any</option>{options("sector")}{picked ? <option value={picked.id}>{picked.label}</option> : null}</select></label>
      <label><span>Listed in</span><select name="list" defaultValue={group.list}><option value="">Any</option>{options("list")}</select></label>
      <label><span>Founded from</span><input name="from" type="number" inputMode="numeric" min={1900} max={2099} placeholder="Any year" defaultValue={group.from ?? ""} /></label>
      <label><span>Founded to</span><input name="to" type="number" inputMode="numeric" min={1900} max={2099} placeholder="Any year" defaultValue={group.to ?? ""} /></label>
    </>
  );
}
