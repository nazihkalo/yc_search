import { one, readGroup, type Group, type Params } from "../../lib/stack/finder";
import { peersById } from "../../lib/stack/peers";
import { validCohort } from "../../lib/stack/queries";

/** The group of companies an address asks for: a named group of peers, or a sector, list and founding years. Sectors and lists the site does not know are dropped. */
export const groupOf = (params: Params): Group => peersById(one(params.peers))?.group ?? readGroup(params, {
  sector: (id) => id.startsWith("sector:") && validCohort(id) === id,
  list: (id) => id !== "all" && !id.startsWith("sector:") && validCohort(id) === id,
});
