import ClientMessages from "../../i18n/ClientMessages";

/** Choosing one's own password before the portal: its form's messages. */
export default function PasswordLayout({ children }: { children: React.ReactNode }) {
  return <ClientMessages scope="password">{children}</ClientMessages>;
}
