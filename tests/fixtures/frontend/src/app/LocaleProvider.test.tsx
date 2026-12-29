import { render, screen } from "@testing-library/react";
import { FormattedMessage } from "react-intl";

import { LocaleProvider } from "@/app/LocaleProvider";

const hello = <FormattedMessage id="greeting" values={{ name: "Ada" }} />;
const page = (): (string | null)[] =>
  ["lang", "dir"].map((name) => document.documentElement.getAttribute(name));

it("changes the language of the page with the text", () => {
  const { rerender } = render(
    <LocaleProvider locale="en">{hello}</LocaleProvider>,
  );
  expect(screen.getByText("Hello, Ada!")).toBeVisible();
  expect(page()).toEqual(["en", "ltr"]);
  rerender(<LocaleProvider locale="ar">{hello}</LocaleProvider>);
  expect(screen.getByText("مرحبا, Ada!")).toBeVisible();
  expect(page()).toEqual(["ar", "rtl"]);
});
