import { loginHandler } from "@/server/writes";

export async function POST(req: Request) {
  return loginHandler(req);
}
