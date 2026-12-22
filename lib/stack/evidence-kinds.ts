// Apart from queries.ts so that browser components can use the labels without the database client.
export type EvidenceKind = "subprocessor" | "disclosed_vendor" | "company_post" | "case_study" | "logo";

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  subprocessor: "Subprocessor list", disclosed_vendor: "Privacy or security page", company_post: "Company’s own post", case_study: "Customer story", logo: "Vendor customer page",
};
