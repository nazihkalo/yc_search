import type { Metadata } from "next";

import { StackIndex, stackIndexMetadata } from "../../../components/stack/stack-pages";

export async function generateMetadata(): Promise<Metadata> {
  return stackIndexMetadata();
}

export default function Page() {
  return <StackIndex />;
}
