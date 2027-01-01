// Shapes shared by the agent's server tools and the chat UI that renders them.
// Keep this file free of server-only imports: client components import it.

export type CompanyFilterInput = {
  query?: string;
  industries?: string[];
  tags?: string[];
  batches?: string[];
  batchFrom?: string;
  batchTo?: string;
  locations?: string[];
  regions?: string[];
  stages?: string[];
  statuses?: string[];
  isHiring?: boolean;
  topCompany?: boolean;
  nonprofit?: boolean;
  ycOnly?: boolean;
  /** Names as the site shows them. A company must use every one. */
  tools?: string[];
  teamSizeMin?: number;
  teamSizeMax?: number;
};

export type CompanySort = "relevance" | "newest" | "oldest" | "team_size" | "name";

export type FounderBrief = {
  id: number;
  name: string;
  title: string | null;
  avatarUrl: string | null;
};

export type CompanyCard = {
  id: number;
  name: string;
  slug: string | null;
  logoUrl: string | null;
  oneLiner: string | null;
  batch: string | null;
  location: string | null;
  industry: string | null;
  tags: string[];
  stage: string | null;
  status: string | null;
  teamSize: number | null;
  isHiring: boolean;
  topCompany: boolean;
  website: string | null;
  ycUrl: string | null;
  founders: FounderBrief[];
  /** Blended relevance (0-1.5) when a topic query was used. */
  score?: number;
  /** One short reason this row answers the question, written by the model. */
  note?: string;
};

export type FounderCard = {
  id: number;
  name: string;
  title: string | null;
  bio: string | null;
  avatarUrl: string | null;
  /** False for founders YC lists as no longer with the company. */
  isActive: boolean;
  /** Role at the current company, extracted from YC's bio and launch text. */
  currentPosition: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  githubUrl: string | null;
  siteUrl: string | null;
  githubFollowers: number | null;
  githubLanguages: string[];
  previousCompanies: string[];
  education: string[];
  company: {
    id: number;
    name: string;
    logoUrl: string | null;
    oneLiner: string | null;
    batch: string | null;
    location: string | null;
    industry: string | null;
    isHiring: boolean;
  };
  note?: string;
};

export type AppliedFilters = CompanyFilterInput & { sort?: CompanySort };

export type CompanySearchOutput = {
  total: number;
  returned: number;
  /** "hybrid" = semantic + keyword, "keyword" = semantic ranking was unavailable. */
  ranking: "hybrid" | "keyword" | "filters";
  filters: AppliedFilters;
  companies: CompanyCard[];
  /** Only when nothing matched: how many companies match if one filter is dropped. */
  relaxations?: Relaxation[];
};

export type Relaxation = { dropped: keyof CompanyFilterInput; total: number };

export type FounderSearchOutput = {
  totalFounders: number;
  returned: number;
  companiesMatched: number;
  /** Matched companies that have no founder profiles indexed yet. */
  companiesWithoutFounders: number;
  filters: AppliedFilters & { founderQuery?: string; hasGithub?: boolean; formerEmployer?: string; school?: string };
  founders: FounderCard[];
  /**
   * Matching companies that have no founder profiles indexed at all (best first, capped).
   * A gap in the data, not evidence that such founders do not exist.
   */
  unprofiledCompanies?: CompanyCard[];
  /** Only when no company matched: how many companies match if one filter is dropped. */
  relaxations?: Relaxation[];
};

export type CompanySetOutput = {
  title: string;
  layout: "list" | "table";
  companies: CompanyCard[];
  missingIds: number[];
};

export type FounderSetOutput = {
  title: string;
  founders: FounderCard[];
  missingIds: number[];
};

export type BreakdownDimension = "batch" | "year" | "industry" | "tag" | "location" | "stage" | "status";

export type BreakdownOutput = {
  title: string;
  dimension: BreakdownDimension;
  chart: "bar" | "line";
  totalCompanies: number;
  filters: AppliedFilters;
  rows: Array<{ label: string; count: number; share: number }>;
};

export type CompanyProfileOutput =
  | { found: false; lookup: string }
  | {
      found: true;
      company: CompanyCard & {
        longDescription: string | null;
        industries: string[];
        regions: string[];
        launchedYear: number | null;
        foundedYear: number | null;
        funding: string | null;
        links: Array<{ label: string; url: string; kind: string }>;
      };
      founders: FounderCard[];
      vendors: Array<{ name: string; category: string; domain: string | null }>;
      similar: CompanyCard[];
    };

export type VendorBreakdownOutput = {
  title: string;
  category: string | null;
  totalCompanies: number;
  vendors: Array<{ id: number; name: string; category: string; domain: string | null; companyCount: number }>;
  categories: Array<{ category: string; companyCount: number }>;
};

export type GraphSetOutput = {
  title: string;
  companyIds: number[];
  companies: CompanyCard[];
};

export type FollowUpsOutput = { suggestions: string[] };

/** What the result canvas can show. Created from a chat block or the explore panel. */
export type CanvasView =
  | { kind: "companies"; title: string; companies: CompanyCard[]; view: "table" | "graph" }
  | { kind: "founders"; title: string; founders: FounderCard[] }
  | { kind: "company"; companyId: number };
