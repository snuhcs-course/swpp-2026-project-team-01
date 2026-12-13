import { afterEach, describe, expect, it, vi } from "vitest";
import { createGoogleCallbackHandler, createGoogleSignInHandler, type GoogleSignInDependencies } from "./google-sign-in";

const auth = vi.hoisted(() => ({ signInWithOAuth: vi.fn(), exchangeCodeForSession: vi.fn() }));
vi.mock("./supabase-auth", async original => ({
  ...await original<typeof import("./supabase-auth")>(),
  createRequestAuthClient: () => ({
    client: { auth },
    redirect: (location: string, cookies: string[] = []) => {
      const headers = new Headers({ location });
      for (const cookie of cookies) headers.append("set-cookie", cookie);
      return new Response(null, { status: 303, headers });
    },
  }),
}));
const origin = "https://findmeatime.com";
const deps = { appOrigin: origin } as GoogleSignInDependencies;
afterEach(() => vi.resetAllMocks());

describe("setup review OAuth return", () => {
  it("records only the fixed review destination in the external browser", async () => {
    auth.signInWithOAuth.mockResolvedValue({ data: { url: "https://accounts.google.com/example" }, error: null });
    const response = await createGoogleSignInHandler(() => deps)(new Request(`${origin}/auth/sign-in?return=setup-review&next=https://evil.example`));
    expect(response.headers.get("location")).toBe("https://accounts.google.com/example");
    expect(response.headers.getSetCookie().join(";")).toContain("fmat_auth_return=setup-review; Path=/auth; Max-Age=600; HttpOnly; SameSite=Lax; Secure");
    expect(auth.signInWithOAuth.mock.calls[0]?.[0].options.redirectTo).toBe(`${origin}/auth/callback`);
  });
  it("keeps review intent if starting OAuth fails", async () => {
    auth.signInWithOAuth.mockResolvedValue({ data: {}, error: new Error("offline") });
    const response = await createGoogleSignInHandler(() => deps)(new Request(`${origin}/auth/sign-in?return=setup-review`));
    expect(response.headers.get("location")).toBe(`${origin}/app?view=setup-review&sign_in=failed`);
  });
  it("keeps review intent after cancellation and clears the return cookie", async () => {
    const response = await createGoogleCallbackHandler(() => deps)(new Request(`${origin}/auth/callback?error=access_denied`, {
      headers: { cookie: "fmat_auth_return=setup-review" },
    }));
    expect(response.headers.get("location")).toBe(`${origin}/app?view=setup-review&sign_in=failed`);
    expect(response.headers.getSetCookie().join(";")).toContain("fmat_auth_return=; Path=/auth; Max-Age=0");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });
});

describe("group invitation guide OAuth return", () => {
  it("records a fixed destination and ignores caller-supplied next URLs", async () => {
    auth.signInWithOAuth.mockResolvedValue({ data: { url: "https://accounts.google.com/example" }, error: null });
    const response = await createGoogleSignInHandler(() => deps)(new Request(`${origin}/auth/sign-in?return=group-guide&next=https://evil.example`));
    expect(response.headers.getSetCookie().join(";")).toContain("fmat_auth_return=group-guide; Path=/auth; Max-Age=600; HttpOnly; SameSite=Lax; Secure");
  });
  it("keeps the guide destination if sign-in is cancelled", async () => {
    const response = await createGoogleCallbackHandler(() => deps)(new Request(`${origin}/auth/callback?error=access_denied`, {
      headers: { cookie: "fmat_auth_return=group-guide" },
    }));
    expect(response.headers.get("location")).toBe(`${origin}/app?view=dashboard&guide=group&sign_in=failed`);
  });
});
