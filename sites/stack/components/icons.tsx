import { Cable, Route, FileSignature, GraduationCap, ShoppingCart, Tags, AtSign, AudioLines, BookOpen, Bug, Calculator, ChartPie, Contact, Cpu, Handshake, HardHat, Image, Laptop, Lock, Megaphone, MemoryStick, MessageCircleQuestion, Mic, PenTool, Repeat, Send, Server, Speech, Target, TextSearch, Waypoints, Workflow, Zap, Activity, BadgeDollarSign, Bot, Box, Braces, Building2, ChartColumn, Cloud, CloudLightning, Code, CreditCard, Database, FlaskConical, GitBranch, Globe, HeartPulse, Headset, KeyRound, Landmark, Layers, Mail, MessageCircle, NotebookPen, Palette, Rocket, Search, ShieldCheck, ShoppingBag, Sparkles, Sprout, Trophy, Users, Warehouse, type LucideIcon } from "lucide-react";

const JOBS: Record<string, LucideIcon> = {
  cloud: Cloud, "web-hosting-and-site-builders": Globe, "app-db": Database, "identity-providers": KeyRound, payments: CreditCard,
  "foundational-llms": Sparkles, "coding-agents": Braces, llmops: FlaskConical, "data-labeling": Tags, integrations: Cable, contracts: FileSignature, training: GraduationCap, ecommerce: ShoppingCart, "vector-databases": Search, "agent-tools": Bot,
  devops: GitBranch, observability: Activity, "product-analytics-cdp-event-infrastructure": ChartColumn, "data-warehouses": Warehouse, "messaging-infrastructure": Mail,
  "ai-support-bots": Headset, crm: Users, "project-management": NotebookPen, compliance: ShieldCheck,
  "model-serving-inference": Cpu, "ai-gateways": Route, neocloud: Server, "wholesale-gpu-capacity": MemoryStick, "search-research-ai": BookOpen, "voice-ai-models-infrastructure": AudioLines, "image-video-ai": Image, "ai-meeting-notetakers": Mic, "ai-dictation": Speech,
  pipelines: Waypoints, "data-orchestration": Workflow, "business-intelligence": ChartPie, workflows: Repeat, "content-creation": PenTool, "application-security": Bug, "endpoint-security": Laptop, "password-managers": Lock,
  "sales-data-providers": Contact, "sales-execution-and-orchestration": Send, "ai-first-gtm-agentic-systems": Zap, "deal-sourcing": Handshake, "email-marketing": AtSign, "marketing-measurement": Target, seo: TextSearch, aeo: MessageCircleQuestion, "paid-ads": Megaphone, fpa: Calculator, construction: HardHat,
  communication: MessageCircle, "software-design": Palette, "back-office": BadgeDollarSign,
};
const PEERS: Record<string, LucideIcon> = {
  everyone: Layers, ai: Sparkles, young: Sprout, devtools: Code, fintech: Landmark, healthcare: HeartPulse, commerce: ShoppingBag, security: ShieldCheck, yc: Rocket, ai50: Trophy, cloud100: CloudLightning,
};
/** Decorative: the job's name always sits beside it. */
export function JobIcon({ category, size = 18 }: { category: string | null; size?: number }) {
  const Icon = JOBS[category ?? ""] ?? Box;
  return <Icon className="icon" size={size} strokeWidth={1.75} aria-hidden="true" />;
}
export function PeerIcon({ id, size = 16 }: { id: string; size?: number }) {
  const Icon = PEERS[id] ?? Building2;
  return <Icon className="icon" size={size} strokeWidth={1.75} aria-hidden="true" />;
}
