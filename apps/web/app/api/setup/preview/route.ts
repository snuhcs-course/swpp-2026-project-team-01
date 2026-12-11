import { createSetupPreviewHandler } from "@lib/server/setup-preview";
import { connection } from "next/server";

const handle = createSetupPreviewHandler();

export async function GET(request: Request) {
  await connection();
  return handle(request);
}
