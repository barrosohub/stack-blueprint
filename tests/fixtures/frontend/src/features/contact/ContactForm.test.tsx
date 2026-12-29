import { fireEvent, render, screen } from "@testing-library/react";

import { ContactForm } from "@/features/contact/ContactForm";
import { ApiError } from "@/shared/api/request";

function send(error: Error): void {
  render(<ContactForm onSubmitForm={() => Promise.reject(error)} />);
  for (const [label, value] of [
    ["Name", "Ada"],
    ["Email", "ada@example.test"],
    ["Message", "Hello, I have a question."],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Send Message" }));
}

describe("ContactForm", () => {
  it("shows the reason of the server", async () => {
    send(new ApiError("http", "x", 422, { reason: "This email is blocked." }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This email is blocked.",
    );
  });

  it("does not show the internal text of an error", async () => {
    send(new Error("connect ECONNREFUSED 10.0.0.1"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not send the message. Try again.",
    );
  });
});
