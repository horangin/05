import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// vitest runs without globals, so React Testing Library cannot register its own auto-cleanup.
afterEach(() => {
  cleanup();
});
