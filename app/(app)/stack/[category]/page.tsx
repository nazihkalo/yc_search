import type { Metadata } from "next";

import { StackCategoryPage, stackCategoryMetadata } from "../../../../components/stack/stack-pages";

type Props = { params: Promise<{ category: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return stackCategoryMetadata((await params).category);
}

export default async function Page({ params }: Props) {
  return <StackCategoryPage slug={(await params).category} />;
}
