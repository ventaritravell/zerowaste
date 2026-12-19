import { redirect } from "next/navigation";

// WhatsApp is coming soon; orders go through Telegram for now (see _later/ for the WhatsApp setup)
export default function WhatsappPage() {
  redirect("/telegram");
}
