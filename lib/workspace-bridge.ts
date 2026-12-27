type CompanyOpener = (companyId: number) => void;

let opener: CompanyOpener | null = null;

/** The dashboard registers here so the command menu, which sits above it, can open a company beside the chat. */
export function registerCompanyOpener(next: CompanyOpener) {
  opener = next;
  return () => {
    if (opener === next) opener = null;
  };
}

/** False when no dashboard is on screen, so the caller should go to the company's page instead. */
export function openCompanyInWorkspace(companyId: number): boolean {
  if (!opener) return false;
  opener(companyId);
  return true;
}
