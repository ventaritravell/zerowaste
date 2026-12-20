import { redirect } from "next/navigation";

/** There is no sign-in any more; old links to /login land on the bin camera. */
export default function LoginPage() {
  redirect("/bin");
}
