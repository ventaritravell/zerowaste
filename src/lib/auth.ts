/**
 * The app has no sign-in: every kitchen screen and action is open to whoever has the link.
 * Handlers still call isAuthorized so a lock can come back in one place later.
 */
export async function isAuthorized(req?: Request): Promise<boolean> {
  void req;
  return true;
}

export const unauthorized = () => Response.json({ error: "unauthorized" }, { status: 401 });
