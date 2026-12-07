// @vitest-environment jsdom
import { useQueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Providers } from "@/components/Providers";

function ClientProbe() {
  const client = useQueryClient();
  return <p>{client ? "client ready" : "no client"}</p>;
}

describe("Providers", () => {
  it("supplies a QueryClient to the tree (used by the root layout)", () => {
    render(
      <Providers>
        <ClientProbe />
      </Providers>,
    );
    expect(screen.getByText("client ready")).toBeInTheDocument();
  });
});
