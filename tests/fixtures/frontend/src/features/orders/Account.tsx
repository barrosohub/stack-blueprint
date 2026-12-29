import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { LoginForm } from "@/features/auth/components/LoginForm";
import { request } from "@/shared/api/request";
import { startAgain } from "@/shared/api/session";

const sessionSchema = z.object({ person: z.string().nullable() });
const ordersSchema = z.array(z.string());
const address = (path: string): URL => new URL(path, window.location.origin);

function Orders(): React.JSX.Element {
  const { data } = useQuery({
    queryKey: ["orders"],
    queryFn: ({ signal }) =>
      request(address("/api/orders"), ordersSchema, { signal }),
  });
  return <p data-testid="orders">{data?.join(", ") ?? "Loading"}</p>;
}

async function change(path: string, body?: unknown): Promise<void> {
  await request(address(path), z.undefined(), {
    method: "POST",
    body: JSON.stringify(body ?? null),
  });
  startAgain();
}

function Session(): React.JSX.Element {
  const { data } = useQuery({
    queryKey: ["session"],
    queryFn: ({ signal }) =>
      request(address("/api/session"), sessionSchema, { signal }),
  });
  if (!data) return <p>Loading</p>;
  if (!data.person)
    return (
      <LoginForm onAuthenticate={(login) => change("/api/login", login)} />
    );
  return (
    <>
      <Orders />
      <button type="button" onClick={() => void change("/api/logout")}>
        Sign out
      </button>
    </>
  );
}

export function Account(): React.JSX.Element {
  return (
    <section aria-label="Account">
      <Session />
    </section>
  );
}
