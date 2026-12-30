// @vitest-environment jsdom
import { HUMAN_CHECK_HEADER, SIGNUP_SURFACE_HEADER } from "@rakazo/contracts";
import { expect, it, vi } from "vitest";
import { authClient } from "./auth";

it("adds the human check's header to the ones every request carries", async () => {
  const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({ success: true }),
  );
  await authClient.signUp.email({
    email: "ada@example.test",
    password: "a long password",
    name: "Ada",
    fetchOptions: { headers: { [HUMAN_CHECK_HEADER]: "token" }, customFetchImpl: request },
  });
  await authClient.emailOtp.sendVerificationOtp({
    email: "ada@example.test",
    type: "sign-in",
    fetchOptions: { headers: { [HUMAN_CHECK_HEADER]: "token" }, customFetchImpl: request },
  });
  for (const [, init] of request.mock.calls) {
    const headers = new Headers(init?.headers);
    expect(headers.get(HUMAN_CHECK_HEADER)).toBe("token");
    expect(headers.get(SIGNUP_SURFACE_HEADER)).toBe("web");
  }
  expect(request).toHaveBeenCalledTimes(2);
});
