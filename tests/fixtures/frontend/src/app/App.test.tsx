import { fireEvent, render, screen } from "@testing-library/react";

import { App } from "@/app/App";

describe("App", () => {
  it("reads the values of `.env.local`", () => {
    render(<App />);
    expect(screen.getByText("Release local")).toBeVisible();
  });

  it("opens the contact form in a dialog of shadcn/ui", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Write to us" }));
    expect(
      await screen.findByRole("button", { name: "Send Message" }),
    ).toBeVisible();
  });
});
