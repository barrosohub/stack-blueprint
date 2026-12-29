import { fireEvent, render, screen } from "@testing-library/react";

import { LoginForm } from "@/features/auth/components/LoginForm";
import { ApiError } from "@/shared/api/request";

function signIn(onAuthenticate: () => Promise<void>, typed = "short"): void {
  render(<LoginForm onAuthenticate={onAuthenticate} />);
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "ada@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: typed },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
}

describe("LoginForm", () => {
  it("works with a password manager, and names the error of the email", async () => {
    render(<LoginForm onAuthenticate={() => Promise.resolve()} />);
    const email = screen.getByLabelText("Email");
    expect(email).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await vi.waitFor(() => {
      expect(email).toHaveAccessibleDescription("Invalid email");
    });
  });

  it("says that the login is wrong, and can be sent again", async () => {
    const onAuthenticate = vi.fn(() =>
      Promise.reject(
        new ApiError("http", "x", 401, { reason: "Unauthorized" }),
      ),
    );
    signIn(onAuthenticate);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The email or the password is wrong.",
    );
    expect(screen.getByLabelText("Password")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await vi.waitFor(() => {
      expect(onAuthenticate).toHaveBeenCalledTimes(2);
    });
  });

  it("shows another reason of the server", async () => {
    const reason = "Too many attempts. Wait 10 minutes.";
    signIn(() => Promise.reject(new ApiError("http", "x", 429, { reason })));
    expect(await screen.findByRole("alert")).toHaveTextContent(reason);
  });

  it("does not show the text of an error without a reason", async () => {
    signIn(() => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.1")));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not sign in. Try again.",
    );
  });

  it("asks for a password, without a rule about its length", async () => {
    const onAuthenticate = vi.fn(() => Promise.resolve());
    signIn(onAuthenticate, "");
    const message = await screen.findByText("Write your password");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      message.textContent,
    );
    expect(onAuthenticate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await vi.waitFor(() => {
      expect(onAuthenticate).toHaveBeenCalledOnce();
    });
  });
});
