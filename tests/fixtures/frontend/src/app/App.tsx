import { env } from "@/config/env";
import { ContactForm } from "@/features/contact/ContactForm";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";

export function App(): React.JSX.Element {
  return (
    <main>
      <h1>Contact us</h1>
      <Dialog>
        <DialogTrigger render={<Button />}>Write to us</DialogTrigger>
        <DialogContent>
          <DialogTitle>Contact</DialogTitle>
          <Input aria-label="Search" />
          <ContactForm onSubmitForm={() => Promise.resolve()} />
        </DialogContent>
      </Dialog>
      <footer>Release {env.VITE_APP_RELEASE}</footer>
    </main>
  );
}
