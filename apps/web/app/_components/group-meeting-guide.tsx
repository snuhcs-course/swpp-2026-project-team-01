"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type CopyStatus = "idle" | "copied" | "failed";

export async function copyGroupAccountId(accountId: string, clipboard: Pick<Clipboard, "writeText">): Promise<"copied" | "failed"> {
  try {
    await clipboard.writeText(accountId);
    return "copied";
  } catch {
    return "failed";
  }
}

export function GroupMeetingGuide({ accountId, openInitially = false }: { readonly accountId: string; readonly openInitially?: boolean }) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const [open, setOpen] = useState(openInitially);

  async function copyId() {
    setCopyStatus(await copyGroupAccountId(accountId, navigator.clipboard));
  }

  return (
    <Dialog onOpenChange={(nextOpen) => { setOpen(nextOpen); setCopyStatus("idle"); }} open={open}>
      <div className="mt-2.5 grid min-h-12 w-full max-w-[720px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl bg-card px-3 py-2 text-card-foreground sm:flex sm:gap-4">
        <span className="col-span-2 whitespace-nowrap text-[10px] font-semibold tracking-wide text-muted-foreground sm:text-xs">PLAN WITH A GROUP</span>
        <span className="min-w-0 text-xs sm:flex-1 sm:text-sm">Make plans together in KakaoTalk.</span>
        <DialogTrigger asChild>
          <Button className="h-9 rounded-lg px-3 text-xs" size="sm" type="button" variant="secondary">How to invite</Button>
        </DialogTrigger>
      </div>
      <DialogContent className="gap-0 bg-card p-5 text-card-foreground sm:max-w-xl sm:p-6">
        <DialogHeader className="mb-5 flex-row items-center gap-4 pr-7 text-left">
          <Image alt="" className="h-auto w-20 shrink-0 object-contain" height={2144} src="/thyme/group-guide-original.png" unoptimized width={1949} />
          <div className="min-w-0">
            <p className="mb-1 text-xs text-muted-foreground">Plan a group meeting</p>
            <DialogTitle className="text-xl leading-tight sm:whitespace-nowrap">Invite Thyme to your group</DialogTitle>
          </div>
        </DialogHeader>
        <DialogDescription className="sr-only">Add Thyme by KakaoTalk ID, invite it to your group, and mention it with your meeting details.</DialogDescription>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-secondary px-4 py-3">
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold tracking-wide text-muted-foreground">KAKAOTALK ID</span>
            <code className="select-all text-lg font-semibold text-foreground">{accountId}</code>
          </div>
          <Button aria-label={`Copy KakaoTalk ID ${accountId}`} className="h-10 rounded-lg px-4 text-xs" onClick={() => void copyId()} size="sm" type="button">
            {copyStatus === "copied" ? "Copied" : "Copy ID"}
          </Button>
        </div>
        {copyStatus === "failed" ? <p className="mt-2 text-xs text-destructive" role="alert">Couldn’t copy. Select the ID above.</p> : <span className="sr-only" role="status">{copyStatus === "copied" ? "KakaoTalk ID copied." : ""}</span>}
        <ol className="mt-5 grid gap-4">
          <li className="flex items-start gap-3 text-sm"><span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">1</span><span>Add Thyme as a friend by ID, then invite it to your group.</span></li>
          <li className="flex items-start gap-3 text-sm"><span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">2</span><span>Mention @Thyme in the group with the meeting’s purpose and your preferred date range.</span></li>
        </ol>
      </DialogContent>
    </Dialog>
  );
}
