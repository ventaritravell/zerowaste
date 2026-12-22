import type { Metadata } from "next";
import { Suspense } from "react";
import { PhoneCamera } from "./PhoneCamera";

export const metadata: Metadata = { title: "Bin camera · phone" };

async function PhoneCameraPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  return <PhoneCamera code={typeof c === "string" ? c : ""} />;
}

export default function Page(props: { searchParams: Promise<{ c?: string }> }) {
  return (
    <Suspense fallback={<main className="h-dvh bg-black" />}>
      <PhoneCameraPage {...props} />
    </Suspense>
  );
}
