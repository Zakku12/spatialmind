import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { LoginForm } from "@/components/login-form";
import { cloudEnabled } from "@/lib/supabase/config";
import { signedIn } from "@/lib/server/http";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  if (!cloudEnabled || await signedIn()) redirect("/");
  return <main className="login-page">
    <header className="login-header"><Brand /></header>
    <div className="login-layout">
      <div className="login-copy"><h1>Make room<br/>for the links.</h1><p>Read, connect and make sense of your research in one space.</p></div>
      <LoginForm failure={(await searchParams).message === "confirmation"}/>
    </div>
  </main>;
}
