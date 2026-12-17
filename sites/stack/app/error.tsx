"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <section className="intro"><h1>This page did not load</h1><p>The data could not be read just now.</p><button className="button" type="button" onClick={reset}>Try again</button></section>;
}
