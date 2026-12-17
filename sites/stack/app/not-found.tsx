import Link from "next/link";

export default function NotFound() {
  return <section className="intro"><h1>Page not found</h1><p>That company or tool is not in the index. <Link href="/">Browse all tools</Link></p></section>;
}
