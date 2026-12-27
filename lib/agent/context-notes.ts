import { contextNote, parseChatContext } from "./context";
import { hydrateCompanies } from "./retrieval";
import type { AgentUIMessage } from "./tools";
import type { CompanyCard } from "./types";

/**
 * Put what was on screen in front of each question for the model. The stored messages are
 * left as the user wrote them. Only the newest question gets current company rows; older
 * ones were already answered, so their ids are enough.
 */
export async function withContextNotes(
  messages: AgentUIMessage[],
  loadCompanies: (ids: number[]) => Promise<CompanyCard[]> = hydrateCompanies,
): Promise<AgentUIMessage[]> {
  const lastUser = messages.findLastIndex((message) => message.role === "user");
  return Promise.all(
    messages.map(async (message, index) => {
      const context = message.role === "user" ? parseChatContext(message.metadata) : null;
      if (!context) return message;
      const ids = context.kind === "company" ? [context.id] : context.kind === "companies" ? context.ids : [];
      // Without the rows the model can still look the ids up, so a failed read must not stop the answer.
      const companies =
        index === lastUser && ids.length > 0
          ? await loadCompanies(ids).catch((error) => {
              console.error("[agent] could not load context companies", error);
              return [];
            })
          : [];
      return { ...message, parts: [{ type: "text" as const, text: contextNote(context, companies) }, ...message.parts] };
    }),
  );
}
