import { Box, Activity, AtSign, AudioLines, BadgeDollarSign, BookOpen, Bot, Braces, Bug, Cable, Calculator, ChartColumn, ChartPie, Cloud, Contact, Cpu, CreditCard, Database, FileSignature, FlaskConical, GitBranch, Globe, GraduationCap, Handshake, HardHat, Headset, Image, KeyRound, Laptop, Lock, Mail, Megaphone, MemoryStick, MessageCircle, MessageCircleQuestion, Mic, NotebookPen, Palette, PenTool, Repeat, Route, Search, Send, Server, ShieldCheck, ShoppingCart, Sparkles, Speech, Tags, Target, TextSearch, Users, Warehouse, Waypoints, Workflow, Zap, type LucideIcon } from "lucide-react";

// One icon per tool category, shared with What Companies Use (sites/stack).
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  cloud: Cloud, "web-hosting-and-site-builders": Globe, "app-db": Database, "identity-providers": KeyRound, payments: CreditCard,
  "foundational-llms": Sparkles, "coding-agents": Braces, llmops: FlaskConical, "data-labeling": Tags, integrations: Cable, contracts: FileSignature, training: GraduationCap, ecommerce: ShoppingCart, "vector-databases": Search, "agent-tools": Bot,
  devops: GitBranch, observability: Activity, "product-analytics-cdp-event-infrastructure": ChartColumn, "data-warehouses": Warehouse, "messaging-infrastructure": Mail,
  "ai-support-bots": Headset, crm: Users, "project-management": NotebookPen, compliance: ShieldCheck,
  "model-serving-inference": Cpu, "ai-gateways": Route, neocloud: Server, "wholesale-gpu-capacity": MemoryStick, "search-research-ai": BookOpen, "voice-ai-models-infrastructure": AudioLines, "image-video-ai": Image, "ai-meeting-notetakers": Mic, "ai-dictation": Speech,
  pipelines: Waypoints, "data-orchestration": Workflow, "business-intelligence": ChartPie, workflows: Repeat, "content-creation": PenTool, "application-security": Bug, "endpoint-security": Laptop, "password-managers": Lock,
  "sales-data-providers": Contact, "sales-execution-and-orchestration": Send, "ai-first-gtm-agentic-systems": Zap, "deal-sourcing": Handshake, "email-marketing": AtSign, "marketing-measurement": Target, seo: TextSearch, aeo: MessageCircleQuestion, "paid-ads": Megaphone, fpa: Calculator, construction: HardHat,
  communication: MessageCircle, "software-design": Palette, "back-office": BadgeDollarSign,
};

/** Decorative: the category's name always sits beside it. */
export function CategoryIcon({ category, className }: { category: string | null; className?: string }) {
  const Icon = CATEGORY_ICONS[category ?? ""] ?? Box;
  return <Icon className={className} strokeWidth={1.75} aria-hidden="true" />;
}
