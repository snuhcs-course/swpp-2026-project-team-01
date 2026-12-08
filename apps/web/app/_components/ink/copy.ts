// English copy for the landing, messaging-channel starts and the /app link step.
// WhatsApp (host-whatsapp-channel D6, D7, D12) reuses the same screens: `wa` holds the words that differ, and
// channelCopy lays them over the iMessage words for a WhatsApp code or binding. Telegram (host-telegram-channel
// D6, D7, D13) does the same with `tg`: the host opens the bot and taps Start instead of sending a written note.
// A WhatsApp start asks for the number as iMessage does (guest-whatsapp-link D3), under `wa.number`'s heading.
// KakaoTalk (host-kakaotalk-channel design 6) lays `kt` over them: the host adds Thyme's KakaoTalk ID as a
// friend and sends the bare code in a 1:1 chat. It is only offered as "Use KakaoTalk instead".
import { SMS_CONSENT_TEXT } from "@lib/contracts/sms-consent";

import type { MessagingChannel } from "@lib/contracts/messaging-channel";

export type Locale = "en" | "ko";
export const LOCALE_COOKIE = "lang";
export const DEFAULT_LOCALE: Locale = "en";

// Old language cookies stay harmless: service screens now always use English.
export function localeOf(_value: string | undefined | null): Locale {
  return DEFAULT_LOCALE;
}

export type ExampleRow = string | { readonly name: string; readonly rest: string };
export type ExampleThread = {
  readonly tag?: string;
  readonly stamp: string;
  readonly alt: boolean;
  readonly lines: readonly { readonly who: "thyme" | "me"; readonly rows: readonly ExampleRow[]; readonly more?: boolean }[];
};

const en = {
  copy: { idle: "Copy", done: "Copied", fallback: "Select the text" },
  landing: {
    signIn: "Sign in",
    headline: ["The assistant that", "negotiates your meetings."],
    lede: "Share your link. Thyme settles the time and books it once you say OK.",
    google: "Continue with Google",
    noImessage: "No iMessage?",
    kakaoStart: "Connect with KakaoTalk",
    agentOr: "Or start from the AI agent you already use",
    agentPrompt: "Help me schedule with Find Me a Time. Read https://findmeatime.com/SKILL.md first. If you can't open it, run `curl -fsSL --max-time 20 https://findmeatime.com/SKILL.md`. Follow the instructions in the document.",
    agentLabel: "Prompt for your agent",
    agentNote: "Paste it into your agent. It walks you through the same setup.",
    agentRegion: "For AI agents",
    agentDoc: "Instructions for agents:",
    stepsTitle: "Get set up in three steps.",
    steps: [
      ["Sign in with Google", "Connect your account and give Thyme access to your calendar."],
      ["Choose your messenger", "Link iMessage or Telegram, then finish setup with Thyme in that conversation."],
      ["Share your booking link", "Thyme sends it when setup is done. Guests can request a time without an account."],
    ],
    // What the service does, each beside a made-up example of it (product requirements: core rules 1 to 4,
    // FR-09, FR-10, FR-12 and FR-14).
    featuresTitle: "Thyme handles the back-and-forth.",
    features: [
      ["It negotiates for you.", "Thyme talks it through with the other person. It asks for what's missing, offers other times when theirs don't work, and asks you privately when nothing fits."],
      ["It knows where you'll be.", "Thyme reads where each meeting is, how you get around and the slack you want, and checks the trip there and the trip after. It never offers a time you can't make."],
      ["Your calendar stays yours.", "People see only the times Thyme offers. Your events, your rules and what you tell Thyme stay private."],
      ["No account for your guests.", "They answer on your booking page, by email or through their own AI agent, and see every time in their own timezone."],
      ["You approve every booking.", "Thyme shows you the exact proposal. Your OK puts it on your Google Calendar, and any change asks you again."],
    ],
    frag: {
      yourCalendar: "Your calendar",
      theySee: "What they see",
      negotiation: [
        { who: "guest", text: "Could we meet next Friday afternoon?" },
        { who: "thyme", text: "Friday afternoon is taken. Would Thursday at 4:00 PM or 4:30 PM work?" },
        { who: "guest", text: "Thursday at 4:00 PM, please." },
        { who: "thyme", text: "Done. I'll confirm as soon as it's approved." },
      ],
      coffee: "Coffee, Yeoksam",
      travel: (minutes: number) => `${minutes} min by transit`,
      buffer: (minutes: number) => `+${minutes} min slack`,
      place: "Seongsu",
      fits: "Fits",
      tooTight: "No time to get there",
      bookingPage: "Booking page",
      email: "Email",
      agent: "Their AI agent",
      noAccount: "No account",
      seoul: "Seoul",
      london: "London",
      proposal: "Proposal",
      minutes: (minutes: number) => `${minutes} min`,
      online: "Online",
      approve: "Approve",
      decline: "Decline",
    },
    tagline: "Thoughtful scheduling. One meeting at a time.",
    rights: "All rights reserved.",
    // Who runs the service and how to reach them, which Photon's 10DLC brand-website check looks for (#488).
    operator: "Run by SNU SWPP 2026 Team 01. Contact",
    contact: "support@findmeatime.com",
    privacy: "Privacy and your data",
    terms: "Terms of service",
    legal: "Privacy and terms",
  },
  examples: {
    label: "Example conversations with Thyme",
    channel: "Text message",
    slide: (i: number, n: number) => `${i} of ${n}`,
    choose: "Choose an example",
    dot: (i: number, n: number) => `Example ${i} of ${n}`,
    // What each thread shows, in thread order, over the conversation on the landing.
    captions: ["Learns your week from your calendar.", "Suggests the rules. You decide.", "Text it like you'd text an assistant.", "Nothing is booked until you say OK."],
    threads: [
      {
        tag: "During setup", stamp: "Today 9:02 AM", alt: true,
        lines: [
          { who: "thyme", rows: ["I read the last 8 weeks of your calendar.", "• Meetings land Tue to Thu, 1 to 5 PM", "• Mornings stay clear", "• Fridays end by 3:00 PM"] },
          { who: "thyme", rows: ["I'll offer people those hours. OK?"] },
          { who: "me", rows: ["Perfect."] },
        ],
      },
      {
        tag: "During setup", stamp: "Today 9:04 AM", alt: true,
        lines: [
          { who: "thyme", rows: ["Your Wednesdays run back to back. 5 of the last 6 had no break after 2 PM."] },
          { who: "thyme", rows: ["Keep 15 minutes free between meetings?"] },
          { who: "me", rows: ["Yes please."] },
          { who: "thyme", rows: ["Done. Wednesdays get a breather."] },
        ],
      },
      {
        tag: "Anytime", stamp: "Yesterday 6:40 PM", alt: true,
        lines: [
          { who: "me", rows: ["By the way, who is Daniel Lee?"] },
          { who: "thyme", rows: ["Daniel is a partner at Lumen Ventures. You met for coffee on Sep 3 and had a call on Oct 1."] },
          { who: "me", rows: ["Find us a time next week."] },
          { who: "thyme", rows: ["Asking him now."] },
        ],
      },
      {
        stamp: "Today 8:30 AM", alt: false,
        lines: [
          { who: "thyme", rows: ["Two requests want Thu 3:00 PM.", { name: "Jisoo Kim", rest: ", investor → Thu 3:00 PM" }, { name: "Minho Park", rest: ", coffee → Fri 10:00 AM" }, "Investors come first. OK?"] },
          { who: "me", rows: ["Who's Minho again?"], more: true },
          { who: "thyme", rows: ["A PM at a robotics startup. You met at demo day in May. He wants hiring advice."], more: true },
          { who: "me", rows: ["OK, go ahead."] },
          { who: "thyme", rows: ["Jisoo is booked. I'll text you when Minho picks a time."] },
        ],
      },
    ] as readonly ExampleThread[],
  },
  // Sending Thyme the link message: the iMessage start on the landing and the /app link step.
  send: {
    start: "Onboard with iMessage",
    startOpensPhone: "Your Messages app opens with a note to Thyme already written. Tap send, then come back here.",
    startOpensDesktop: "Opens Messages with a note to Thyme already written: on a Mac, right here; on another computer, through a QR code for your iPhone.",
    // iMessage, not SMS: the only text-message consent is the number form's own checkbox (#488).
    fine: "By sending, you agree to get iMessage messages from Thyme about your meetings. Reply STOP to stop anytime.",
    to: "To",
    open: "Open Messages",
    opensNote: "Your Messages app opens with this note written. Tap send, then come back here.",
    qrTag: "IPHONE",
    qrTitle: "Scan with your iPhone",
    qrBody: "Messages opens with the note written. Tap send.",
    qrAlt: "QR code that opens Messages on your iPhone with the note to Thyme written",
    macTag: "MAC",
    macTitle: "Open Messages on this Mac",
    macBody: "Sends from the iMessage signed in on this Mac. It has to send from your phone number: in Messages, Settings, iMessage, set Start new conversations from to your number.",
    copyTag: "ANYWHERE",
    copyTitle: "Copy and send it yourself",
    copyBody: "Send this exact text to Thyme's number.",
    waitingFor: (time: string) => `Waiting · code works for ${time}`,
    expiredAt: (time: string) => `Expired at ${time}`,
    expiredMark: "Expired",
    close: "Close",
    popupTitle: "Send Thyme one message",
    popupLede: "It's already written. Send it from your phone number, not an Apple ID email, and this page moves on by itself.",
    expiredTitle: "This code expired.",
    expiredLede: "Codes work for 15 minutes, so nobody else can use one later. Make a new one and send it the same way.",
    newCode: "Make a new code",
    left: (time: string) => `${time} left`,
    waiting: "Waiting for your message…",
    waitingLede: "Tap send in Messages. It has to come from your phone number: Thyme's line can't receive messages sent from an Apple ID email. This page moves on as soon as it arrives.",
    waitingStartLede: "Tap send in Messages, then come back here. Next, you sign in with Google once.",
    reopen: "Messages didn't open, or the note is gone? Open it again",
    received: "Got your message.",
    receivedLede: "One step left: sign in with Google, and that links it to your account.",
    from: "From",
    finishBy: (time: string) => `Finish within ${time}`,
    unavailable: "Starting from iMessage isn't available yet.",
    error: "Couldn't reach Thyme. Try again in a moment.",
    limited: "Too many tries for now. Wait a little and try again.",
    lost: "The answer was lost. Try again; it won't be repeated.",
  },
  // The /app link step after Google sign-in.
  // The number asked before an iMessage link code (imessage-number-registration D3), from the landing
  // redesign's phone screen.
  number: {
    heading: "Which number do you use for iMessage?",
    lede: "Thyme only reads messages from numbers it knows. Enter yours, then send Thyme one message from it.",
    label: "Mobile number",
    country: "Country code",
    help: "Hyphens are added for you.",
    errorKr: "Enter a mobile number like 10-1234-5678.",
    errorOther: "Check the number. It looks incomplete.",
    errorServer: "Couldn't register this number. Try again in a moment.",
    submit: "Next",
    fine: "Thyme uses this number to recognize your messages. It never sends it a text unless you tick the box above.",
    // The optional SMS consent for the Photon 10DLC campaign (#488); keep it word for word with the campaign.
    // The SMS channel's consent too (sms-channel design 5), versioned in the contract.
    smsConsent: SMS_CONSENT_TEXT,
    privacyLink: "Privacy Policy",
    termsLink: "Terms",
    and: "and",
  },
  link: {
    heading: "Connect Thyme to your iMessage",
    lede: "Send Thyme one message from the iMessage you use. It's already written, and sending it links this account.",
    ledePhone: "Send Thyme one message. It's already written for you, and sending it links this account.",
    altDesktop: "No iPhone, or rather not now?",
    altPhone: "On Android, or rather not now?",
    skip: "Go to your workspace",
    // The code links on arrival (link-on-code D1, D2): the linked screen names the sender and offers the way back.
    connected: "Your iMessage is linked.",
    connectedLede: "You can onboard with Thyme in iMessage. Thyme just sent you a hello there.",
    // Back from Google consent started at Thyme's Calendar link (host-imessage-channel D19).
    calendarConnected: "Google Calendar is connected.",
    calendarConnectedLede: "Setup continues in iMessage. Thyme just sent you the next step there.",
    linkedTo: "Linked to",
    notMine: "Not my number — unlink",
    unlinking: "Unlinking…",
    goHome: "Go to Home",
    chatWeb: "Or chat with Thyme on the web",
    expired: "Time's up.",
    expiredLede: "The note ran out before your message came in. A new one takes a tap.",
    again: "Write a new message",
    askTitle: "Connect a messaging app",
    askLede: "Choose where Thyme should reach you to finish setup and coordinate meetings.",
    unavailableTitle: "Messaging is unavailable right now.",
    unavailableLede: "We couldn't start a secure link. Try again in a moment; your Google sign-in is saved.",
    retry: "Try again",
    chooseAnother: "Choose a messaging app",
    openConnected: (name: string) => "Open " + name,
    switchTo: (name: string) => `Use ${name} instead`,
    optIn: "Thyme will message you on WhatsApp about your requests. If you have not written for a day, it sends a short notice instead.",
    privacyTelegram: "Telegram keeps bot chats on its servers. Find Me a Time sends your request summaries here.",
  },
  // The words that differ for KakaoTalk, laid over the iMessage ones by channelCopy, and the KakaoTalk code's own.
  kt: {
    landing: { noImessage: "No KakaoTalk?", kakaoStart: "Connect with KakaoTalk" },
    send: {
      start: "Connect with KakaoTalk",
      startOpensPhone: "Add Thyme as a friend in KakaoTalk, then send the code shown here.",
      startOpensDesktop: "Add Thyme as a friend in KakaoTalk, then send the code shown here.",
      waitingStartLede: "Add Thyme by KakaoTalk ID and send the code in a 1:1 chat. Next, sign in with Google once.",
      open: "Open KakaoTalk",
      fine: "By sending the code, you agree to get KakaoTalk messages from Thyme about your meetings. Send stop to stop anytime.",
      waitingLede: "Send the code in your KakaoTalk chat with Thyme. This page moves on as soon as it arrives.",
      unavailable: "KakaoTalk isn't available yet.",
    },
    link: {
      heading: "Connect Thyme to your KakaoTalk",
      lede: "Add Thyme as a KakaoTalk friend, then send it this code in a 1:1 chat. That links this account.",
      ledePhone: "Add Thyme as a KakaoTalk friend, then send it this code in a 1:1 chat. That links this account.",
      altDesktop: "Rather not now?",
      altPhone: "Rather not now?",
      connected: "Your KakaoTalk is linked.",
      notMine: "Not my KakaoTalk — unlink",
      connectedLede: "You can onboard with Thyme in KakaoTalk. Thyme just sent you a hello there.",
      calendarConnectedLede: "Setup continues in KakaoTalk. Thyme just sent you the next step there.",
    },
    // The KakaoTalk code's screen (host-kakaotalk-channel "Linking KakaoTalk by a code"): the privacy sentence
    // and, when the host is linked elsewhere, what linking ends come before the ID and the code.
    code: {
      privacy: "Your KakaoTalk chat with Thyme passes through Kakao and our relay phone, which keeps the chat history.",
      replaces: (name: string) => `Linking KakaoTalk ends your ${name} link.`,
      idLabel: "Thyme's KakaoTalk ID",
      idHelp: "In KakaoTalk, add a friend by ID and search for this ID.",
      copyId: "Copy ID",
      copyIdLabel: "Copy the KakaoTalk ID",
      codeLabel: "Code",
      copyCode: "Copy code",
      copyCodeLabel: "Copy the link code",
      waiting: (time: string) => `Waiting for your code. It works until ${time}.`,
    },
  },
  // The words that differ for WhatsApp, laid over the ones above by channelCopy.
  wa: {
    landing: { noImessage: "No WhatsApp?" },
    // The number asked before a WhatsApp link code too (guest-whatsapp-link D3).
    number: {
      heading: "Which number do you use for WhatsApp?",
      fine: "Thyme uses this number to recognize your messages. It never sends it a text unless you tick the box above.",
    },
    send: {
      start: "Onboard with WhatsApp",
      startOpensPhone: "WhatsApp opens with a note to Thyme already written. Tap send, then come back here.",
      startOpensDesktop: "Opens WhatsApp with a note to Thyme already written: on this computer, or through a QR code for your phone.",
      fine: "By sending, you agree to get WhatsApp messages from Thyme about your meetings. Reply STOP to stop anytime.",
      open: "Open WhatsApp",
      opensNote: "WhatsApp opens with this note written. Tap send, then come back here.",
      qrTag: "PHONE",
      qrTitle: "Scan with your phone",
      qrBody: "WhatsApp opens with the note written. Tap send.",
      qrAlt: "QR code that opens WhatsApp on your phone with the note to Thyme written",
      macTag: "THIS COMPUTER",
      macTitle: "Open WhatsApp here",
      macBody: "Opens WhatsApp Web or the WhatsApp app on this computer.",
      popupLede: "It's already written. Send it from the WhatsApp you use, and this page moves on by itself.",
      waitingLede: "Tap send in WhatsApp. This page moves on as soon as it arrives.",
      waitingStartLede: "Tap send in WhatsApp, then come back here. Next, you sign in with Google once.",
      reopen: "WhatsApp didn't open, or the note is gone? Open it again",
      unavailable: "Starting from WhatsApp isn't available yet.",
    },
    link: {
      heading: "Connect Thyme to your WhatsApp",
      lede: "Send Thyme one message from the WhatsApp you use. It's already written, and sending it links this account.",
      altDesktop: "Rather not now?",
      altPhone: "Rather not now?",
      connected: "Your WhatsApp is linked.",
      connectedLede: "You can onboard with Thyme in WhatsApp. Thyme just sent you a hello there.",
      calendarConnectedLede: "Setup continues in WhatsApp. Thyme just sent you the next step there.",
    },
  },
  // The words that differ for SMS (sms-channel design 5), laid over the iMessage ones by channelCopy: the code
  // is texted from the phone's Messages to the gateway number, after the consent box.
  sm: {
    landing: { noImessage: "Not on an iPhone?" },
    send: {
      start: "Onboard by text message",
      startOpensPhone: "Your Messages app opens with a text to Thyme already written. Tap send, then come back here.",
      startOpensDesktop: "Text Thyme's number from your phone: scan the QR code, or send the code yourself.",
      fine: "SMS is not end-to-end encrypted, and your carrier's message and data rates may apply. Reply STOP to stop anytime, HELP for help.",
      opensNote: "Your Messages app opens with this text written. Tap send, then come back here.",
      qrTag: "PHONE",
      qrTitle: "Scan with your phone",
      qrBody: "Messages opens with the text written. Tap send.",
      qrAlt: "QR code that opens Messages on your phone with the text to Thyme written",
      copyBody: "Text this exact message to Thyme's number.",
      popupTitle: "Text Thyme one message",
      popupLede: "It's already written. Send it from your phone's Messages, and this page moves on by itself.",
      waitingLede: "Tap send in Messages. This page moves on as soon as your text arrives.",
      waitingStartLede: "Tap send in Messages, then come back here. Next, you sign in with Google once.",
      reopen: "Messages didn't open, or the text is gone? Open it again",
      unavailable: "Starting by text message isn't available right now.",
    },
    link: {
      heading: "Connect Thyme by text message",
      lede: "Agree to texts, then text Thyme one code from your phone. Sending it links this number to your account.",
      ledePhone: "Agree to texts, then text Thyme one code. It's written for you, and sending it links this number.",
      altDesktop: "Rather not now?",
      altPhone: "Rather not now?",
      connected: "Your number is linked by text.",
      connectedLede: "You can onboard with Thyme by text message. Thyme just texted you a hello.",
      calendarConnectedLede: "Setup continues by text message. Thyme just texted you the next step.",
    },
  },
  // The words that differ for Telegram, laid over the iMessage ones by channelCopy.
  tg: {
    landing: { noImessage: "No Telegram?" },
    send: {
      start: "Onboard with Telegram",
      startOpensPhone: "Telegram opens at Thyme's bot. Tap Start, then come back here.",
      startOpensDesktop: "Opens Thyme's bot in Telegram: on this computer, or through a QR code for your phone.",
      fine: "By tapping Start, you agree to get Telegram messages from Thyme about your meetings. Send /stop to stop anytime.",
      open: "Open Telegram",
      opensNote: "Telegram opens at Thyme's bot. Tap Start, then come back here.",
      qrTag: "PHONE",
      qrTitle: "Scan with your phone",
      qrBody: "Telegram opens at Thyme's bot. Tap Start.",
      qrAlt: "QR code that opens Thyme's bot in Telegram on your phone",
      macTag: "THIS COMPUTER",
      macTitle: "Open Telegram here",
      macBody: "Opens Telegram Desktop or Telegram Web on this computer.",
      copyBody: "Open this link in Telegram, or send the code to the bot.",
      popupTitle: "Start Thyme's bot in Telegram",
      popupLede: "Open Thyme's bot in the Telegram you use and tap Start. This page moves on by itself.",
      waitingLede: "Tap Start in Telegram. This page moves on as soon as it arrives.",
      waitingStartLede: "Tap Start in Telegram, then come back here. Next, you sign in with Google once.",
      reopen: "Telegram didn't open? Open it again",
      unavailable: "Starting from Telegram isn't available yet.",
    },
    link: {
      heading: "Connect Thyme to your Telegram",
      lede: "Open Thyme's bot in the Telegram you use and tap Start. That links this account.",
      ledePhone: "Open Thyme's bot in Telegram and tap Start. That links this account.",
      altDesktop: "Rather not now?",
      altPhone: "Rather not now?",
      connected: "Your Telegram is linked.",
      notMine: "Not my Telegram — unlink",
      connectedLede: "You can onboard with Thyme in Telegram. Thyme just sent you a hello there.",
      calendarConnectedLede: "Setup continues in Telegram. Thyme just sent you the next step there.",
    },
  },
};

export type Copy = typeof en;

export const COPY: Record<Locale, Copy> = { en, ko: en };

// The words for a channel's screens: WhatsApp's, Telegram's or KakaoTalk's laid over the iMessage ones.
export function channelCopy(t: Copy, channel: MessagingChannel): Copy {
  if (channel === "imessage") return t;
  const over = channel === "whatsapp" ? t.wa : channel === "kakaotalk" ? t.kt : channel === "sms" ? t.sm : t.tg;
  const number = channel === "whatsapp" ? { ...t.number, ...t.wa.number } : t.number;
  return { ...t, landing: { ...t.landing, ...over.landing }, link: { ...t.link, ...over.link }, number, send: { ...t.send, ...over.send } };
}
