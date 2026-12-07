import { LoginView } from "@/features/auth/components/LoginView";

function first(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

/** /login?next=/goals&error=<code>. Both values are validated/mapped in LoginView, never rendered raw. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const { next, error } = await searchParams;
  return <LoginView next={first(next)} error={first(error)} />;
}
