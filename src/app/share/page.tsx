import { TomCertoApp } from "@/components/TomCertoApp";

export default async function ShareTargetPage({
  searchParams,
}: {
  searchParams: Promise<{ url?: string; text?: string }>;
}) {
  const params = await searchParams;
  const raw = params.url || params.text || "";
  const match = raw.match(/https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\S+/);
  return <TomCertoApp initialSharedUrl={match ? match[0] : ""} initialTab="analyze" />;
}
