/**
 * @jest-environment node
 *
 * Runs the real Supabase client libraries. Only the network and the Next.js
 * request context are replaced.
 */
import { NextRequest } from "next/server";

import { GET, HEAD } from "@/app/auth/confirm/route";
import {
  resendConfirmation,
  signIn,
  signOut,
  signUp,
  type AuthFailure,
} from "@/lib/auth/actions";
import { requireUser } from "@/lib/auth/session";
import { getSiteOrigin, getSupabaseEnv } from "@/lib/supabase/env";
import { proxy } from "@/proxy";

const SUPABASE_URL = "https://ref.supabase.co";
const SESSION_COOKIE = "sb-ref-auth-token";
const VERIFIER_COOKIE = "sb-ref-auth-token-code-verifier";
const USER = { id: "11111111-1111-4111-8111-111111111111", email: "a@b.co" };
const PASSWORD = "correct horse";

type CookieWrite = { name: string; value: string; options?: object };
const mockJar = new Map<string, string>();
const mockWrites: CookieWrite[] = [];
let mockHeaders = new Headers();

jest.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...mockJar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      mockWrites.push({ name, value, options });
      if (options?.maxAge === 0) mockJar.delete(name);
      else mockJar.set(name, value);
    },
  }),
  headers: async () => mockHeaders,
}));

type Reply = { status?: number; body?: unknown } | "offline";
let replies: Record<string, Reply>;
const requests: { path: string; url: URL; body: Record<string, unknown> }[] =
  [];

function toBase64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function createSession(expiresIn = 3600) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const claims = { sub: USER.id, email: USER.email, exp: expiresAt };
  const signature = Buffer.from("signature").toString("base64url");
  return {
    access_token: `${toBase64Url({ alg: "HS256", typ: "JWT" })}.${toBase64Url(claims)}.${signature}`,
    refresh_token: "refresh",
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: expiresAt,
    user: USER,
  };
}

function toCookie(value: unknown): string {
  return `base64-${toBase64Url(value)}`;
}

function authError(status: number, code: string): Reply {
  return { status, body: { code, message: `provider text for ${code}` } };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** The destination of the redirect that `run` ends with. */
async function redirectOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw error;
  }
  throw new Error("Expected a redirect");
}

const originalEnv = process.env;
const originalFetch = global.fetch;

beforeEach(() => {
  process.env = {
    ...originalEnv,
    NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-key",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
    NEXT_PUBLIC_SITE_URL: "https://slate.example",
  };
  mockJar.clear();
  mockWrites.length = 0;
  mockHeaders = new Headers();
  requests.length = 0;
  replies = {};
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/auth/v1", "");
    requests.push({ path, url, body: JSON.parse(String(init?.body ?? "{}")) });
    const reply = replies[path];
    if (!reply) throw new Error(`Unexpected request to ${path}`);
    if (reply === "offline") throw new TypeError("fetch failed");
    return Response.json(reply.body ?? {}, {
      status: reply.status ?? 200,
      // The client reads error codes only from versioned responses.
      headers: { "x-supabase-api-version": "2024-01-01" },
    });
  });
});

afterAll(() => {
  process.env = originalEnv;
  global.fetch = originalFetch;
});

function unconfigure() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "";
}

describe("configuration", () => {
  it("prefers the publishable key and falls back to the anon key", () => {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    expect(getSupabaseEnv()).toEqual({ url: SUPABASE_URL, key: "public-key" });
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
    expect(getSupabaseEnv()?.key).toBe("anon-key");
  });

  it("is null when a value is missing or the URL is unusable", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "not a url";
    expect(getSupabaseEnv()).toBeNull();
    process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
    expect(getSupabaseEnv()).toBeNull();
  });

  it("never falls back to an administrative key", () => {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "admin";
    process.env.SUPABASE_SECRET_KEY = "admin";
    expect(getSupabaseEnv()).toBeNull();
  });

  it("reduces the site URL to its origin", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://slate.example/path/";
    expect(getSiteOrigin()).toBe("https://slate.example");
    process.env.NEXT_PUBLIC_SITE_URL = "javascript:alert(1)";
    expect(getSiteOrigin()).toBeNull();
  });
});

describe("signIn", () => {
  const attempt = () => signIn(null, form({ email: USER.email, password: PASSWORD }));

  it("stores the session in cookies scripts cannot read, then opens the workspace", async () => {
    replies["/token"] = { body: createSession() };
    expect(await redirectOf(attempt())).toBe("/issues");
    const write = mockWrites.find(({ name }) => name === SESSION_COOKIE);
    expect(write?.options).toMatchObject({ httpOnly: true, sameSite: "lax" });
  });

  it("rejects missing values without a request", async () => {
    const result = await signIn(null, form({ email: " ", password: "" }));
    expect(result).toMatchObject({
      code: "validation",
      fieldErrors: {
        email: "Email is required",
        password: "Password is required",
      },
    });
    expect(requests).toHaveLength(0);
  });

  it.each<[string, Reply, AuthFailure["code"]]>([
    ["wrong credentials", authError(400, "invalid_credentials"), "invalid_credentials"],
    ["an unconfirmed email", authError(400, "email_not_confirmed"), "email_not_confirmed"],
    ["rate limiting", authError(429, "over_request_rate_limit"), "rate_limited"],
    ["a server failure", { status: 503 }, "unavailable"],
    ["a network failure", "offline", "unavailable"],
    ["an unknown error", authError(400, "new_code"), "unexpected"],
  ])("explains %s and keeps the email", async (_name, reply, code) => {
    replies["/token"] = reply;
    const result = await attempt();
    expect(result).toMatchObject({ ok: false, code, email: USER.email });
    expect(result?.message).not.toContain("provider text");
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(mockJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("reports a missing configuration", async () => {
    unconfigure();
    expect(await attempt()).toMatchObject({ code: "not_configured" });
  });
});

describe("signUp", () => {
  const attempt = () =>
    signUp(null, form({ email: ` ${USER.email} `, password: PASSWORD }));

  it("asks for confirmation and sends the link to this site", async () => {
    replies["/signup"] = { body: USER };
    expect(await redirectOf(attempt())).toBe("/check-email");
    expect(requests[0].body).toMatchObject({ email: USER.email });
    expect(requests[0].url.searchParams.get("redirect_to")).toBe(
      "https://slate.example/auth/confirm",
    );
    expect(mockJar.has(VERIFIER_COOKIE)).toBe(true);
  });

  it("uses the request's origin when no site URL is set", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "";
    mockHeaders = new Headers({ origin: "http://localhost:3000" });
    replies["/signup"] = { body: USER };
    await redirectOf(attempt());
    expect(requests[0].url.searchParams.get("redirect_to")).toBe(
      "http://localhost:3000/auth/confirm",
    );
  });

  it("opens the workspace when confirmation is not required", async () => {
    replies["/signup"] = { body: createSession() };
    expect(await redirectOf(attempt())).toBe("/issues");
  });

  it.each(["user_already_exists", "email_exists"])(
    "does not reveal a registered address (%s)",
    async (code) => {
      replies["/signup"] = authError(422, code);
      expect(await redirectOf(attempt())).toBe("/check-email");
    },
  );

  it.each([
    ["", "Password is required"],
    ["short", "Use at least 8 characters"],
    ["é".repeat(37), "Use a shorter password"],
  ])("rejects the password %p", async (password, message) => {
    const result = await signUp(null, form({ email: "nope", password }));
    expect(result?.fieldErrors).toEqual({
      email: "Enter a valid email address",
      password: message,
    });
    expect(requests).toHaveLength(0);
  });

  it.each<[Reply, AuthFailure["code"], string | undefined]>([
    [authError(422, "weak_password"), "weak_password", "password"],
    [authError(400, "email_address_not_authorized"), "email_not_allowed", "email"],
    [authError(422, "signup_disabled"), "signup_disabled", undefined],
    [authError(429, "over_email_send_rate_limit"), "rate_limited", undefined],
    ["offline", "unavailable", undefined],
  ])("explains a failure (%#)", async (reply, code, field) => {
    replies["/signup"] = reply;
    const result = await attempt();
    expect(result).toMatchObject({ code, email: USER.email });
    expect(Object.keys(result?.fieldErrors ?? {})).toEqual(field ? [field] : []);
  });
});

describe("resendConfirmation", () => {
  it("requests a new sign-up link without confirming the address exists", async () => {
    replies["/resend"] = { body: {} };
    const result = await resendConfirmation(null, form({ email: USER.email }));
    expect(result).toMatchObject({ ok: true, email: USER.email });
    expect(result?.message).toMatch(/^If that address/);
    expect(requests[0].body).toMatchObject({ type: "signup", email: USER.email });
  });

  it("explains rate limiting", async () => {
    replies["/resend"] = authError(429, "over_email_send_rate_limit");
    expect(
      await resendConfirmation(null, form({ email: USER.email })),
    ).toMatchObject({ ok: false, code: "rate_limited" });
  });
});

describe("signOut", () => {
  it.each<[string, Reply]>([
    ["succeeds", { status: 200 }],
    ["cannot be reached", "offline"],
  ])("clears this browser's session when Supabase %s", async (_name, reply) => {
    mockJar.set(SESSION_COOKIE, toCookie(createSession()));
    replies["/logout"] = reply;
    expect(await signOut()).toEqual({ ok: true });
    expect(mockJar.has(SESSION_COOKIE)).toBe(false);
    expect(requests[0].url.searchParams.get("scope")).toBe("local");
  });
});

describe("requireUser", () => {
  it("returns the user verified by Supabase", async () => {
    mockJar.set(SESSION_COOKIE, toCookie(createSession()));
    replies["/user"] = { body: USER };
    expect((await requireUser()).user).toEqual(USER);
    expect(requests.map(({ path }) => path)).toEqual(["/user"]);
  });

  it.each<[string, Reply | null, string]>([
    ["there is no session", null, "unauthenticated"],
    ["the token is rejected", authError(403, "bad_jwt"), "unauthenticated"],
    ["Supabase is down", { status: 503 }, "unavailable"],
  ])("throws when %s", async (_name, reply, code) => {
    if (reply) {
      mockJar.set(SESSION_COOKIE, toCookie(createSession()));
      replies["/user"] = reply;
    }
    await expect(requireUser()).rejects.toMatchObject({
      name: "SessionError",
      code,
    });
  });

  it("throws when Slate is not configured", async () => {
    unconfigure();
    await expect(requireUser()).rejects.toMatchObject({ code: "not_configured" });
  });
});

describe("confirmation link", () => {
  const open = (query: string) =>
    redirectOf(GET(new NextRequest(`https://slate.example/auth/confirm${query}`)));

  it.each(["signup", "email"])("signs in with a token hash (%s)", async (type) => {
    replies["/verify"] = { body: createSession() };
    expect(await open(`?token_hash=hash&type=${type}`)).toBe("/issues");
    expect(requests[0].body).toMatchObject({ token_hash: "hash", type });
    expect(mockJar.has(SESSION_COOKIE)).toBe(true);
  });

  it("signs in with a code in the browser that signed up", async () => {
    mockJar.set(VERIFIER_COOKIE, toCookie("verifier"));
    replies["/token"] = { body: createSession() };
    expect(await open("?code=abc")).toBe("/issues");
    expect(requests[0].body).toEqual({
      auth_code: "abc",
      code_verifier: "verifier",
    });
  });

  it("offers sign-in when the code is opened in another browser", async () => {
    expect(await open("?code=abc")).toBe("/sign-in?notice=email_confirmed");
    mockJar.set(VERIFIER_COOKIE, toCookie("from another sign-up"));
    replies["/token"] = authError(400, "bad_code_verifier");
    expect(await open("?code=abc")).toBe("/sign-in?notice=email_confirmed");
  });

  it("reports a used or expired link", async () => {
    replies["/verify"] = authError(403, "otp_expired");
    expect(await open("?token_hash=hash&type=signup")).toBe(
      "/sign-in?error=link_invalid",
    );
    mockJar.set(VERIFIER_COOKIE, toCookie("verifier"));
    replies["/token"] = authError(404, "flow_state_not_found");
    expect(await open("?code=abc")).toBe("/sign-in?error=link_invalid");
  });

  it("separates an outage from a bad link", async () => {
    replies["/verify"] = "offline";
    expect(await open("?token_hash=hash&type=signup")).toBe(
      "/sign-in?error=unavailable",
    );
  });

  it.each([
    "",
    "?error=access_denied&error_code=otp_expired",
    "?token_hash=hash",
    "?token_hash=hash&type=recovery",
  ])("rejects %p without a request", async (query) => {
    expect(await open(query)).toBe("/sign-in?error=link_invalid");
    expect(requests).toHaveLength(0);
  });

  it("goes to sign-in when Slate is not configured", async () => {
    unconfigure();
    expect(await open("?code=abc")).toBe("/sign-in");
  });

  it("does not use the link for a HEAD request", () => {
    expect(HEAD().status).toBe(200);
    expect(requests).toHaveLength(0);
  });
});

describe("proxy", () => {
  function visit(
    path: string,
    { session, ...init }: {
      session?: unknown;
      method?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    const request = new NextRequest(`https://slate.example${path}`, init);
    if (session) request.cookies.set(SESSION_COOKIE, toCookie(session));
    return proxy(request);
  }

  it.each(["/issues", "/issues/anything", "/issues?issue=KEY-1"])(
    "sends a signed-out visitor from %s to sign-in",
    async (path) => {
      const response = await visit(path);
      expect(response.headers.get("location")).toBe(
        "https://slate.example/sign-in",
      );
    },
  );

  it.each(["/sign-in", "/sign-up", "/check-email", "/issues-help"])(
    "leaves %s open",
    async (path) => {
      expect((await visit(path)).headers.get("location")).toBeNull();
    },
  );

  it("lets a signed-in user through and forbids caching", async () => {
    replies["/user"] = { body: USER };
    const response = await visit("/issues", { session: createSession() });
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("refreshes an expired session for both the page and the browser", async () => {
    replies["/token"] = { body: { ...createSession(), refresh_token: "next" } };
    replies["/user"] = { body: USER };
    const response = await visit("/issues", { session: createSession(-60) });
    const cookie = response.cookies.get(SESSION_COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true });
    expect(response.headers.get("x-middleware-request-cookie")).toContain(
      cookie?.value,
    );
    expect(response.headers.get("expires")).toBe("0");
  });

  it("clears a session that can no longer be refreshed", async () => {
    replies["/token"] = authError(400, "refresh_token_not_found");
    const response = await visit("/issues", { session: createSession(-60) });
    expect(response.headers.get("location")).toMatch(/\/sign-in$/);
    expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({
      value: "",
      maxAge: 0,
    });
  });

  it("persists a successfully refreshed session during a Server Action", async () => {
    replies["/token"] = { body: { ...createSession(), refresh_token: "next" } };
    replies["/user"] = { body: USER };
    const response = await visit("/issues", {
      session: createSession(-60),
      method: "POST",
      headers: { "next-action": "id" },
    });
    expect(response.headers.get("location")).toBeNull();
    const cookie = response.cookies.get(SESSION_COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true });
    expect(response.headers.get("x-middleware-request-cookie")).toContain(
      cookie?.value,
    );
  });

  it("does not redirect a Server Action, but does redirect a faked one", async () => {
    const headers = { "next-action": "id" };
    const action = await visit("/issues", { method: "POST", headers });
    expect(action.headers.get("location")).toBeNull();
    const page = await visit("/issues", { headers });
    expect(page.headers.get("location")).toMatch(/\/sign-in$/);
  });

  // Next.js re-renders the page when a Server Action's response changes a
  // cookie. That render redirects to sign-in and discards what was typed.
  it("leaves cookies alone when a save finds the session has ended", async () => {
    replies["/token"] = authError(400, "refresh_token_not_found");
    const response = await visit("/issues", {
      session: createSession(-60),
      method: "POST",
      headers: { "next-action": "id" },
    });
    expect(response.headers.get("location")).toBeNull();
    // The action itself must still see that the session is gone.
    expect(response.headers.get("x-middleware-request-cookie") ?? "").not.toContain(
      "base64-",
    );
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("does not treat an outage as signed out", async () => {
    replies["/user"] = { status: 503 };
    const response = await visit("/issues", { session: createSession() });
    expect(response.headers.get("location")).toBeNull();
  });

  it("protects the workspace when Slate is not configured", async () => {
    unconfigure();
    expect((await visit("/issues")).headers.get("location")).toMatch(
      /\/sign-in$/,
    );
  });

  it.each(["?code=abc", "?error=access_denied&error_code=otp_expired"])(
    "forwards a confirmation that fell back to the root (%s)",
    async (query) => {
      expect((await visit(`/${query}`)).headers.get("location")).toBe(
        `https://slate.example/auth/confirm${query}`,
      );
    },
  );
});
