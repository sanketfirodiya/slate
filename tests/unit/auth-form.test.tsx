import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { redirect } from "next/navigation";

import AuthLayout from "@/app/(auth)/layout";
import CheckEmailPage from "@/app/(auth)/check-email/page";
import SignInPage from "@/app/(auth)/sign-in/page";
import SignUpPage from "@/app/(auth)/sign-up/page";
import { AuthForm } from "@/components/auth/auth-form";
import { ResendForm, settleAction } from "@/components/auth/resend-form";
import {
  resendConfirmation,
  signIn,
  signUp,
  type AuthErrorCode,
  type AuthFailure,
} from "@/lib/auth/actions";
import { isSupabaseConfigured } from "@/lib/supabase/env";

jest.mock("@/lib/auth/actions", () => ({
  signIn: jest.fn(),
  signUp: jest.fn(),
  resendConfirmation: jest.fn(),
}));
jest.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: jest.fn() }));

const mockSignIn = jest.mocked(signIn);
const mockSignUp = jest.mocked(signUp);
const mockResend = jest.mocked(resendConfirmation);

const EMAIL = "a@b.co";

function failure(
  code: AuthErrorCode,
  extra: Partial<AuthFailure> = {},
): AuthFailure {
  return { ok: false, code, message: `Message: ${code}`, email: EMAIL, ...extra };
}

async function submit(name: string, password = "correct horse") {
  const user = userEvent.setup();
  const form = within(screen.getByRole("form", { name }));
  await user.clear(form.getByLabelText("Email"));
  await user.type(form.getByLabelText("Email"), EMAIL);
  await user.type(form.getByLabelText("Password"), password);
  await user.click(form.getByRole("button"));
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(isSupabaseConfigured).mockReturnValue(true);
});

describe("AuthForm", () => {
  it.each([
    ["sign-in", "Sign in", mockSignIn],
    ["sign-up", "Create an account", mockSignUp],
  ] as const)("%s submits what was entered", async (mode, name, action) => {
    action.mockResolvedValue(failure("unexpected"));
    render(<AuthForm mode={mode} />);
    await submit(name);

    expect(action).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(action.mock.calls[0][1])).toEqual({
      email: EMAIL,
      password: "correct horse",
    });
  });

  it("shows the error, keeps the email and focuses the cleared password", async () => {
    mockSignIn.mockResolvedValue(failure("invalid_credentials"));
    render(<AuthForm mode="sign-in" />);
    await submit("Sign in");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Message: invalid_credentials",
    );
    expect(screen.getByLabelText("Email")).toHaveValue(EMAIL);
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Password")).toHaveFocus();
    expect(
      screen.queryByRole("form", { name: "Resend confirmation email" }),
    ).not.toBeInTheDocument();
  });

  it("ties field errors to their fields and focuses the first", async () => {
    mockSignUp.mockResolvedValue(
      failure("validation", {
        fieldErrors: { email: "Bad email", password: "Too short" },
      }),
    );
    render(<AuthForm mode="sign-up" />);
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "Use at least 8 characters",
    );
    await submit("Create an account");

    const email = screen.getByLabelText("Email");
    expect(email).toBeInvalid();
    expect(email).toHaveAccessibleDescription("Bad email");
    expect(email).toHaveFocus();
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "Too short",
    );
  });

  it("offers a new link, with the email filled in, when unconfirmed", async () => {
    mockSignIn.mockResolvedValue(failure("email_not_confirmed"));
    mockResend.mockResolvedValue({ ok: true, message: "Sent", email: EMAIL });
    render(<AuthForm mode="sign-in" />);
    await submit("Sign in");

    const resend = within(
      await screen.findByRole("form", { name: "Resend confirmation email" }),
    );
    expect(resend.getByLabelText("Email")).toHaveValue(EMAIL);
    await userEvent.click(resend.getByRole("button"));
    expect(await resend.findByRole("status")).toHaveTextContent("Sent");
  });

  it("keeps the form and email when the request itself fails", async () => {
    mockSignIn.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AuthForm mode="sign-in" />);
    await submit("Sign in");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "could not be reached",
    );
    expect(screen.getByLabelText("Email")).toHaveValue(EMAIL);
  });

  it("ignores a second submit while pending and keeps focus", async () => {
    let finish!: (state: AuthFailure) => void;
    mockSignIn.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<AuthForm mode="sign-in" />);
    await submit("Sign in");

    const button = screen.getByRole("button", { name: "Signing in…" });
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.type(screen.getByLabelText("Password"), "{Enter}");
    await act(async () => finish(failure("unexpected")));

    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });
});

describe("settleAction", () => {
  it("lets redirects through", async () => {
    const redirecting = (async () => redirect("/issues"))();
    await expect(settleAction(redirecting, new FormData())).rejects.toThrow(
      "NEXT_REDIRECT",
    );
  });
});

describe("ResendForm", () => {
  it("shows an error, keeps the email and focuses the field", async () => {
    mockResend.mockResolvedValue(
      failure("validation", { email: "nope", fieldErrors: { email: "Bad" } }),
    );
    render(<ResendForm />);
    await userEvent.type(screen.getByLabelText("Email"), "nope");
    await userEvent.click(screen.getByRole("button"));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("nope");
    expect(screen.getByLabelText("Email")).toHaveFocus();
  });
});

describe("account pages", () => {
  async function renderSignIn(query: Record<string, string>) {
    // The link message is an async Server Component. React resolves it in the
    // browser build too, but logs that this is unsupported.
    jest.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      render(
        <SignInPage
          params={Promise.resolve({})}
          searchParams={Promise.resolve(query)}
        />,
      );
    });
  }

  afterEach(() => jest.restoreAllMocks());

  it("sign-in shows no message by default", async () => {
    await renderSignIn({});
    expect(screen.getByRole("form", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create an account" }),
    ).toHaveAttribute("href", "/sign-up");
  });

  it("sign-in explains a failed link and offers a new one", async () => {
    await renderSignIn({ error: "link_invalid" });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("expired or was already used");
    expect(
      within(alert).getByRole("link", { name: "request a new link" }),
    ).toHaveAttribute("href", "/check-email");
  });

  it("sign-in says to retry a link that could not be checked", async () => {
    await renderSignIn({ error: "unavailable" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "open the link in your email again",
    );
  });

  it("sign-in welcomes a newly confirmed user", async () => {
    await renderSignIn({ notice: "email_confirmed" });
    expect(screen.getByRole("status")).toHaveTextContent("email is confirmed");
  });

  it("sign-up links to sign-in", () => {
    render(<SignUpPage />);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("check-email offers a new link and sign-in", () => {
    render(<CheckEmailPage />);
    expect(
      screen.getByRole("heading", { name: "Check your email" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Resend confirmation email" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("replaces the forms with a notice when Slate is not configured", () => {
    const page = (
      <AuthLayout params={Promise.resolve({})}>
        <SignUpPage />
      </AuthLayout>
    );
    const { rerender } = render(page);
    expect(screen.getByRole("form")).toBeInTheDocument();

    jest.mocked(isSupabaseConfigured).mockReturnValue(false);
    rerender(
      <AuthLayout params={Promise.resolve({})}>
        <SignUpPage />
      </AuthLayout>,
    );
    expect(
      screen.getByRole("heading", { name: "Slate is not configured" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});
