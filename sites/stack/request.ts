import { readGroup, type Group, type Params } from "../../lib/stack/finder";
import { validCohort } from "../../lib/stack/queries";

/** The group of companies an address asks for, dropping sectors and lists the site does not know. */
export const groupOf = (params: Params): Group => readGroup(params, {
  sector: (id) => id.startsWith("sector:") && validCohort(id) === id,
  list: (id) => id !== "all" && !id.startsWith("sector:") && validCohort(id) === id,
});
