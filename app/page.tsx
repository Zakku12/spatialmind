import { redirect } from "next/navigation";
import { Workspace } from "@/components/workspace/workspace";
import { cloudEnabled } from "@/lib/supabase/config";
import { signedIn } from "@/lib/server/http";

export default async function Page() {
  const session = await signedIn();
  if (cloudEnabled && !session) redirect("/login");
  return <Workspace cloud={cloudEnabled} model={cloudEnabled && Boolean(process.env.OPENAI_API_KEY)} email={session?.user.email ?? null} />;
}
