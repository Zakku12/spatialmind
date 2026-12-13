import { cloudEnabled } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";

export const problem = (error: string, status = 400) => Response.json({ error }, { status });

export function sameOrigin(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const incoming = new URL(origin);
    const internal = new URL(request.url);
    const host = request.headers.get("host") || internal.host;
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || internal.protocol.slice(0, -1);
    return incoming.host === host && incoming.protocol === `${protocol}:` && origin === incoming.origin;
  } catch {
    return false;
  }
}

export async function signedIn() {
  if (!cloudEnabled) return null;
  const db = await serverClient();
  const { data: { user } } = await db.auth.getUser();
  return user ? { db, user } : null;
}

export async function limitedJson(request: Request, max: number): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > max) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
