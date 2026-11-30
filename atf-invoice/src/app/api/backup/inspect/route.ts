import { inspectBackup } from "@/lib/services/backup";

export async function GET(req: Request) {
  try {
    const name = new URL(req.url).searchParams.get("name") ?? "";
    return Response.json(await inspectBackup(name));
  } catch (e) {
    return new Response((e as Error).message, { status: 400 });
  }
}
