import { isMessagingChannel, whatsappOffered } from "@lib/contracts/messaging-channel";
import { kakaotalkAccountIdIfConfigured } from "@lib/server/kakaotalk";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Landing } from "@/app/_components/ink/landing";

// The public entry page: what the product is, the Google start (or, with `?flow=imessage`, `?flow=whatsapp`, `?flow=telegram` or `?flow=kakaotalk`, the corresponding messenger start), the agent prompt, and where agents find the host instructions (also declared as the Markdown
// alternate). Service UX writing is English-only.
export const metadata: Metadata = {
  alternates: { types: { "text/markdown": "/SKILL.md" } },
};

type SearchParams = Promise<{ flow?: string }>;

export default function Page({ searchParams }: { readonly searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <Entry searchParams={searchParams} />
    </Suspense>
  );
}

async function Entry({ searchParams }: { readonly searchParams: SearchParams }) {
  const { flow } = await searchParams;
  // While WhatsApp is hidden (WHATSAPP_OFFERED, issue #221), an old /?flow=whatsapp link starts from Telegram.
  const channel = flow === "whatsapp" && !whatsappOffered(process.env) ? "telegram" : flow;
  return <Landing flow={isMessagingChannel(channel) ? channel : null} kakaotalkConfigured={Boolean(kakaotalkAccountIdIfConfigured())} locale="en" />;
}
