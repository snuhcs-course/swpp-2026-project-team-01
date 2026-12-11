"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useSetup } from "./setup-context";

export function OpenTimesPreview({ proposalHash }: { readonly proposalHash: string }) {
  const { reload } = useSetup();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="font-medium">Your open times</figcaption>
      {failed ? (
        <div role="alert">
          <p>Open times could not be loaded. Refresh the review and try again.</p>
          <Button onClick={() => { void reload(); setAttempt(attempt + 1); setFailed(false); }} type="button" variant="outline">Try again</Button>
        </div>
      ) : (
        <img
          alt="Open times for the proposed settings. Pale ranges are available; numbered times are recommendations."
          className="h-auto w-full rounded-xl"
          height={1350}
          onError={() => setFailed(true)}
          src={`/api/setup/preview?proposalHash=${encodeURIComponent(proposalHash)}&attempt=${attempt}`}
          width={1080}
        />
      )}
    </figure>
  );
}
