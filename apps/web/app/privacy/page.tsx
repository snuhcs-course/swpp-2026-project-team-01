import type { Metadata } from "next";
import { type LegalDocument, LegalPage, type LegalSearchParams } from "../_components/legal-document";

// The public data notice, P11 (data-stewardship: public data notice;
// operations-and-release design 10 and 11, D11 and D12): what each audience's
// data is used for, who processes it, how long it is kept, deletion (a host's
// own from Settings, self-service-account-deletion D7, or on request; a guest
// account's history and deletion, guest-account-history D1 to D3)
// and the support contact, in English and in Korean (?lang=ko). It states only
// what the code does; change it together with the retention rules in
// supabase/schemas/app/functions/cleanup_retained_records.sql. /privacy-policy
// serves the same notice. The text-message section carries the statements the
// Photon 10DLC campaign review checks (#488) and the SMS channel's relay,
// carrier, gateway phone and consent record (sms-channel D11, D15); keep it
// consistent with the SMS consent (lib/contracts/sms-consent.ts), the consent
// beside the number field and the terms' SMS section.
// The email-meetings section (host-email-cc task 6.1) follows the retention
// of email meetings in supabase/schemas/app/functions/cleanup_email_records.sql.
export const metadata: Metadata = {
  description: "How Find Me a Time uses, keeps and deletes the data of hosts and the people who book with them.",
  title: "Privacy and your data",
};

const SUPPORT_ADDRESS = "support@findmeatime.com";
const GOOGLE_POLICY = "https://developers.google.com/terms/api-services-user-data-policy";

const EN: LegalDocument = {
  intro:
    "Find Me a Time schedules external one-to-one meetings for hosts who sign in with Google. People who book with a host do not need an account. This page says what we collect, why, who processes it, how long we keep it and how to have it deleted.",
  lang: "en",
  other: { href: "/privacy?lang=ko", label: "한국어" },
  sections: [
    {
      id: "who",
      paragraphs: [
        `Find Me a Time is run by Stockdale Labs. Write to ${SUPPORT_ADDRESS} with any question or request about your data; we answer within two working days.`,
      ],
      title: "Who we are",
    },
    {
      id: "hosts",
      items: [
        "Your Google identity (name, email address and Google account ID) to sign you in.",
        "Access to the Google calendars you select, to suggest your scheduling rules, find free times and create the booked event in your calendar. We read event times, busy status and locations of the calendars you choose; the analysis behind suggestions is deleted after 24 hours.",
        "If you upload a weekly schedule image, it is sent to OpenAI to suggest visible free hours. We do not keep the image or extracted private text. Suggested hours are held in your setup draft; only hours you review and confirm become booking settings. Google Calendar remains connected so confirmed bookings can be added to your chosen calendar.",
        "The settings you confirm, your public handle, the requests made to you and your conversations with the assistant.",
        "Private assistant memory from your own words, such as conversational preferences and dated life context, and unresolved questions. Every memory save is acknowledged; you can ask what is remembered or ask to forget it. Memory never changes booking rules and is never shared with requesters.",
        "If you link them: the iMessage address you link, or for SMS the mobile number you text us from, or for KakaoTalk the chat's room ID and the profile name KakaoTalk shows and, once you write through our relay computer, a keyed hash of your KakaoTalk user ID (never the ID itself), kept with your account until the link ends and, encrypted, with each message you send for 30 days, and the personal agents you connect.",
      ],
      paragraphs: ["When you become a host we collect:"],
      title: "Hosts",
    },
    {
      id: "requesters",
      items: [
        "Your name and email address, to send you the booking link and the meeting's status.",
        "The details of your request and your conversation with the assistant.",
        "If you choose Continue with Google: your Google name and email, and, only if you allow it, read-only access to your calendars and their events. We use your events only to find when you are free, to plan your own travel between places and, in a group meeting set up in a KakaoTalk group, to show them to you on your own grid; they are never shown to the host or any agent.",
        "If you upload a calendar screenshot: the image is sent to OpenAI to suggest visible free time ranges. We do not keep the image or extracted event text in the request; only the time windows you review and confirm are saved. Do not upload details you do not want processed.",
        "If you write by email: the messages in your email thread with the service.",
      ],
      paragraphs: ["When you ask a host for a meeting we collect:"],
      title: "People who book with a host",
    },
    {
      id: "email-meetings",
      items: [
        "The email address and the name in the email header of the host and of each person on the thread, encrypted, with a keyed hash of each address so we can match later replies. We send to these addresses only replies in that thread.",
        "The thread's subject, encrypted, and the text of each authenticated message from the host or a person of the meeting, which the assistant reads to find a time. Messages from anyone else on the thread are not read.",
        "The times offered, who agreed to which time and the email message each agreement came from, and the booked event's time and calendar ID. The event is created in the host's calendar with the attendees as guests, so Google sends them its invitation.",
        "An email meeting and everything above are deleted 30 days after it stopped, expired or was cancelled, or 30 days after its booked event ended. Its email records follow the 30-day rule below.",
      ],
      paragraphs: [
        "A host can copy our assistant's email address on their own email to someone, and the assistant then finds a time with the people on that thread and books it in the host's calendar. For such an email meeting we keep:",
      ],
      title: "Email meetings a host starts",
    },
    {
      id: "group-rooms",
      items: [
        "The group is told only what our account's fixed messages say: the KakaoTalk name of the member who asked; the host's display name, when the meeting has a host (and, for a link to claim a meeting posted before 30 November 2026, the name Google gives for the account that claimed it); the meeting's purpose, length, dates and link, and, for a meeting with no host, the place to meet when the member who asked named one; how many of the expected people have answered; the numbered options, each with a short reason: how many can make it once at least three have answered, whether it falls in the hours of the meal the purpose names, on a weekend or on a weekday evening, and, for a meeting with a place once at least three have answered with Google, whether none of their trips to it is too long or could not be estimated, never who has an event or where; and the booked time, its place or Google Meet link, and a calendar file. It is never told who has answered, who cannot make an option, anyone's events, places or email address, or anything else about the host.",
        "Most meetings set up this way have no host. Then nobody, the member who asked included, is shown anyone else's answer or calendar: the group gets only how many have answered and the times that work for everyone, or for the most people when none does, which in a small group can still tell its members when someone is free. A member who answers with Google gives up our access to their calendar as soon as the answer is sent, and we keep no place from it, unless the member who asked named where to meet: then we keep the places of the events that make them busy, only to check whether they can get to that place in time, never to show them, and they are deleted with the meeting. To check it, we send the meeting's place and those event places, with no name or event title, to Google's route service. No calendar event is created. When the member who asked confirms a time, we email one invitation for it, from our own sending address and with a calendar file attached, to each member who answered with Google or typed an email address on a painted answer, and send its members no other email. The meeting is deleted with everyone's answers, typed email addresses included, and its organizer's hash 30 days after its dates end. When the member who asked is a host of ours who can take requests, the meeting is theirs, and they see what any host of a group meeting sees: the names of those who answered and of who cannot make each option, never their events or places. Until 30 November 2026 a member we did not know got a link to claim the meeting instead, and whoever signed in first on it became its host; links posted then work until they expire. The member who asked can cancel the meeting in the group.",
        "Members answer with Google, as people who book with a host do (above), or paint the times they can meet without signing in. A painted answer keeps the name you type and the times you paint; every other time in the meeting's dates counts as one you cannot make. Your browser keeps a random code in a cookie for that meeting's link (fmat_paint, for 60 days; we keep only a one-way hash of it), so only that browser can change the answer. Before a member who answers with Google sends their answer, their own page shows each of their calendar events with its title on the grid, so they can tell which event a block is and mark it as a time they can make, and lists their calendars with the events of each (up to 20 calendars), so ticking one shows it on the grid at once; only the ticked ones count toward their answer. The titles are read from Google for that page alone, and only while the browser holds a cookie (fmat_room_titles, holding a one-way code for that answer alone) that their own Google sign-in set; it lasts as long as the fmat_room_google cookie below, 60 days, unless the member presses Sign out of this browser on their page, which removes both from that browser and changes nothing in their answer. Without it, as for someone else at that browser whom the fmat_room_google cookie below sends to that answer, the grid shows the events without titles and offers to continue with Google again; it still shows the times of the events on every calendar on the member's list, as their own grid does. The titles are not stored or sent to our analytics, and are never shown to the host, the member who asked, other members or the group; once the answer is sent, the page shows only the times sent. Answering either way also sets a cookie that marks this browser for that meeting (fmat_room_google, or fmat_painted_ followed by a code for the meeting), so it is not offered the other way too. The Google one holds the address of your own answer, so the same browser opens it again without another Google screen. A painted answer may also keep an email address you type to get the meeting's invitation. We use it only for that: once the time is confirmed, we send that one invitation email ourselves, from our own sending address and with a calendar file attached, whether or not the meeting has a host, and send it at most three such invitations a day. We never add it to a host's calendar event, never show it to the host, the member who asked, other members or the group, never treat it as confirmed and never send it to our analytics, and you can change or clear it with your answer. A painted answer with no email address gets no invitation, only the group's confirmation and its calendar file. A host, when the meeting has one, sees the typed name marked as painted. Painted answers are kept and deleted like the meeting's other answers.",
      ],
      paragraphs: ["Since 30 November 2026, a member of a KakaoTalk group our account is in can set up a group meeting by asking the assistant there:"],
      title: "Group meetings set up in a KakaoTalk group",
    },
    {
      id: "calendar",
      paragraphs: [
        "Calendar access is used only to schedule the meetings you ask for. A host's private events, rules and notes are never shown to the person booking, and a requester's calendar is never shown to the host: each side sees only the times offered and the meeting agreed.",
        "A requester's calendar access lasts only for one request and is deleted when the request closes, when its link expires or when you choose Disconnect. If you book while signed in to your own account, the request uses that account's Google connection instead, which stays until you disconnect Google or delete the account. A host can disconnect Google at any time.",
      ],
      title: "How we use your calendar",
    },
    {
      id: "google",
      links: [{ href: GOOGLE_POLICY, label: "Google API Services User Data Policy" }],
      paragraphs: [
        "Find Me a Time's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.",
        "We use Google user data only for the scheduling features this page describes, and share it only as those features need: with the other party, the names, email addresses and meeting details that scheduling requires (the times offered, the agreed meeting and its calendar invitation), and with the providers below that run the service. We do not use it for advertising, and we do not use it to develop, improve or train generalized AI or machine-learning models.",
      ],
      title: "Google user data",
    },
    {
      id: "processors",
      items: [
        "Supabase (database and sign-in) and Vercel (hosting), in the United States.",
        "OpenAI, which runs the assistant and reads optional calendar screenshots. We call it with storage turned off; under OpenAI's API terms the data is not used to train models, and OpenAI may keep it for up to 30 days to monitor abuse. We have no zero-retention agreement with OpenAI.",
        "Google, for sign-in and Calendar.",
        "Cloudflare, which sends our transactional email from no-reply@findmeatime.com and runs our domain.",
        "AgentMail, which holds the email threads of requests made by email and of email meetings a host starts, and Photon, which carries iMessage and WhatsApp conversations.",
        "For anyone who links SMS: our gateway phone, an Android phone we run with its own Korean SIM, which sends and receives our text messages; the phone carriers, which carry them and can read them, since SMS is not end-to-end encrypted; and SMS Gate, whose cloud service hands the texts we send to the gateway phone. When SMS Gate's end-to-end encryption is turned on, the texts and numbers we send reach its cloud encrypted. Texts you send go from the gateway phone straight to our service and never pass through SMS Gate's cloud. The gateway phone's message app and the SMS Gate app keep their own copies of the texts.",
        "PostHog, which measures how the web app and the assistant are used. In your browser it receives the pages you open with any booking link, code or query removed, your clicks and scrolls (which element, not its text), page load times, errors in the page, the referring site, your browser and device type and an approximate location derived from your IP address, and a recording of the page's layout and your clicks in which all text, typed values and images are hidden. It sets first-party cookies and local storage (ph_*) to tell repeat visits apart. When you sign in as a host, it links these to your host account ID, handle, sign-up date, linked messaging channel and whether a calendar is connected. From our servers it receives which actions happened, such as a request started, a booking confirmed or cancelled, a message received on a channel or a tool the assistant used, without their content. It does not receive conversations, messages, calendars, names, email addresses or phone numbers. PostHog stores this data in the United States and keeps events for up to 1 year and recordings for 30 days.",
        "Kakao and our relay phone, for a host who links KakaoTalk. Kakao carries the chat between the host and our KakaoTalk account, and our relay phone, an Android phone we run that is signed in to that account, reads the host's messages and sends our replies. The relay phone's KakaoTalk app keeps the chat history of every linked host for as long as our KakaoTalk account exists. The relay app itself keeps no message text once our service has received it. Unlinking or sending stop ends every later message.",
        "KakaoTalk group chats that our KakaoTalk account is in. Our relay computer, a Mac we run that is signed in to that account, sends every member's text messages in such a group to our service, with each sender's KakaoTalk user ID and name and the group's name. It also sends how many members the group has and whether it is an open chat, which we keep with the group, and, when the group's members change, their KakaoTalk user IDs, which our service checks and does not keep. A message that calls our assistant by name is answered in the group, and it reaches the assistant's model together with the group's other messages since the last call. Messages that do not call it are kept for at most 24 hours and only for that purpose. A call and the messages sent with it are part of that group's conversation with the assistant, deleted 30 days after the group's last call. When the group's meetings are on, we also keep, while the assistant answers a call, that call's text, its sender's KakaoTalk name, a keyed hash of their KakaoTalk user ID and the group's name, and delete them once the answer is sent, or after 24 hours at most. In a group with no meeting, a call starts one instead of an answer from the assistant: a model reads the call's text and, for the terms it leaves out, the group's messages kept before it, for the meeting's purpose, length, dates and number of people only, and the group's kept messages up to the call are then deleted. A call that gives no dates starts nothing and is asked for them: that call and the messages before it then stay with the group's kept messages, for at most 24 hours, so that the call that gives the dates can use them. A call that asks our assistant about something else is answered by the assistant and starts nothing. A member whose call starts a meeting is kept as its organizer by that hash, and their KakaoTalk name, which the group already sees, is kept encrypted with the group's meeting until it is booked or cancelled, or, for a meeting whose dates pass unbooked, until the group next calls our account, only so that our account's messages in that group and the assistant's view of the meeting can name them as the one who confirms or cancels it; it is not put in the host's notices, on the meeting page or in analytics. A member who then sends Thyme 맞아 in the group to confirm that the Google account that took their meeting is theirs is kept with that account by the same hash, until its host removes them in Connected apps. When a member asks in words to book a time, cancel the meeting or stop the assistant, which cannot be undone, we ask them to confirm in a later message and, for that, keep encrypted a keyed hash of their KakaoTalk user ID, what was asked and which meeting, with no message text; it counts for 10 minutes, and is deleted when the meeting is booked or cancelled, or after 24 hours at most. Anyone in the group can remove our account, which ends every later message.",
      ],
      paragraphs: [
        "These providers process data for us. The assistant sees only what the person it is talking to may see, with booking links and codes removed first.",
      ],
      title: "Who processes your data",
    },
    {
      id: "sms",
      paragraphs: [
        "To link SMS, as a host or for updates on one request, you tick a box agreeing to receive meeting notifications and assistant replies by text message (SMS) from Find Me a Time, and then text us a code. The box starts unticked, no code is given without it, we never ask for your number and we never text first. When you enter a mobile number to link iMessage or WhatsApp, a separate box offers the same agreement; you can link your number without ticking it, and we do not keep that choice.",
        "When your number is linked by SMS we keep a consent record: a keyed hash of your number (never the number itself), whether you linked as a host or a guest, the version of the consent text, when you agreed, and when and why the link ended. We keep it for four years after the link ends, as proof of your consent, and then delete it.",
        `Message frequency may vary. Message and data rates may apply. Reply STOP (or 수신거부) to any text from us to stop them, and reply HELP for help or write to ${SUPPORT_ADDRESS}.`,
        "Mobile information will not be sold or shared with third parties for promotional or marketing purposes. SMS opt-in data and consent are excluded from all other sharing on this page: we share them only with the providers that deliver our text messages, SMS Gate and the phone carriers, and never for purposes unrelated to sending you those messages.",
      ],
      title: "Text messages (SMS)",
    },
    {
      id: "protection",
      items: [
        "Every connection to the service uses HTTPS (TLS), and browsers are told never to connect without it.",
        "Google sign-in and Calendar tokens are encrypted with AES-256-GCM before they are stored, with a key kept outside the database.",
        "Booking links and link codes are stored only as one-way hashes, so the database never holds the links themselves.",
        "Your data sits in a database schema the public database API does not expose. Only our server reads and writes it, and it checks who is asking before every action; each host and each requester can reach only their own records.",
        "Our database and hosting providers encrypt stored data at rest. Access to production is limited to the team members who run the service, and every recovery or deletion an operator runs is recorded.",
        "Before any text reaches the AI assistant, booking links and codes are removed, and the assistant sees only what the person it is talking to may see.",
      ],
      paragraphs: ["We protect your data, including Google user data, with these measures:"],
      title: "How we protect your data",
    },
    {
      id: "retention",
      items: [
        "A closed request (booked, declined, withdrawn or expired) and everything under it, including the conversation: deleted 90 days after it closed.",
        "A request you sent while signed in to your account, with its conversation: kept while the account exists, so your Requests list shows it. When the account is deleted, the request follows the 90-day rule above.",
        "A draft started on a host's page and never completed: deleted after 24 hours.",
        "Email threads, and iMessage, SMS and KakaoTalk records: deleted after 30 days. This includes, encrypted, the text of each message you send us one-to-one on iMessage, WhatsApp, SMS or KakaoTalk, which we keep for those 30 days so we can look into and process again a message we handled wrongly; group chat messages are kept only as described above. SMS consent records: deleted four years after the link ends.",
        "A message sent to us on iMessage, WhatsApp, SMS or KakaoTalk by someone whose messenger is not linked to a Find Me a Time account: its text is kept, encrypted, for up to 7 days so our team can fix linking problems, without the sender's number, name or conversation. Only our operator can read it, with a key kept outside the service, and it is then deleted. Group chats and messages from linked accounts are not kept this way.",
        "Records that prevent duplicate actions and enforce limits: deleted after 30 days; spending records of the assistant after 90 days.",
        "An account and its settings: kept until you delete the account, 7 days after you ask for it in Settings.",
        "Private assistant memories last until you ask to forget them, their dated context expires or the account is deleted. Resolved questions are cleared. Content-free replay keys can remain until account deletion; forgetting memory does not erase conversation history or provider-side copies.",
      ],
      paragraphs: [
        "Copies outside our database are not removed by these rules: the event in a host's calendar, emails in your own mailbox, threads in AgentMail, messages on your phone, the KakaoTalk chat history on Kakao's servers and on our relay phone, the texts on our SMS gateway phone and in SMS Gate's records, OpenAI's abuse-monitoring logs, and the conversation runtime's own session record at our host.",
      ],
      title: "How long we keep it",
    },
    {
      id: "deletion",
      paragraphs: [
        `You delete your account in Settings, whether you host or only book with others: open Delete account and type your handle, or your Google address if you have no handle. The deletion runs 7 days later, and signing in again before then cancels it; we email you when it is scheduled, cancelled and done. It deletes the account's data, its request history, its Google connection and its sign-in. Requests you received that are still open are closed and their guests told by email; meetings you hosted stay in your calendar. Requests you sent to other hosts that are still open are withdrawn, and meetings you booked with them that have not started are cancelled, which removes the event and tells the host. We keep only the handle you used so that nobody else can take it over.`,
        `If you cannot sign in, or want a request deleted, write to ${SUPPORT_ADDRESS} from the address you use with us. For a request we delete the request and its conversation.`,
      ],
      title: "Deleting your data",
    },
    {
      id: "never",
      paragraphs: ["We do not sell data, show ads, or use your data to train AI models. We do not sell or share mobile information with third parties for promotional or marketing purposes. Nothing is booked without the host's explicit approval."],
      title: "What we never do",
    },
  ],
  title: "Privacy and your data",
  updated: "Last updated 2026-12-13",
};

const KO: LegalDocument = {
  intro:
    "Find Me a Time은 Google로 로그인한 호스트를 위해 외부 1:1 미팅 일정을 잡아 줍니다. 호스트와 미팅을 잡는 분은 계정이 필요 없습니다. 이 페이지는 무엇을 왜 수집하는지, 누가 처리하는지, 얼마나 보관하는지, 어떻게 삭제를 요청하는지 설명합니다.",
  lang: "ko",
  other: { href: "/privacy", label: "English" },
  sections: [
    {
      id: "who",
      paragraphs: [`Find Me a Time은 스톡데일랩스가 운영합니다. 데이터에 관한 질문이나 요청은 ${SUPPORT_ADDRESS}로 보내 주세요. 영업일 기준 2일 안에 답합니다.`],
      title: "운영자",
    },
    {
      id: "hosts",
      items: [
        "로그인을 위한 Google 신원(이름, 이메일 주소, Google 계정 ID).",
        "선택한 Google 캘린더에 대한 접근 권한. 일정 규칙을 제안하고, 빈 시간을 찾고, 확정된 일정을 캘린더에 만드는 데 씁니다. 선택한 캘린더의 일정 시간, 바쁨 여부, 장소를 읽으며, 제안에 쓴 분석은 24시간 뒤 삭제합니다.",
        "주간 시간표 이미지를 올리면 OpenAI로 전송하여 화면에 보이는 빈 시간을 제안합니다. 이미지와 추출된 비공개 내용은 저장하지 않습니다. 제안된 시간은 설정 초안에 보관되며, 직접 검토·확인한 시간만 예약 설정이 됩니다. Google 캘린더 연결은 유지하며, 확정된 예약은 선택한 캘린더에 추가됩니다.",
        "확인한 설정, 공개 핸들, 받은 요청, 어시스턴트와의 대화.",
        "연결한 경우: 연결한 iMessage 주소, SMS라면 저희에게 문자를 보낸 휴대폰 번호, KakaoTalk이라면 대화방 ID와 KakaoTalk에 표시되는 프로필 이름, 저희 중계 컴퓨터를 통해 메시지를 보낸 뒤로는 KakaoTalk 사용자 ID를 키로 해시한 값(ID 자체는 저장하지 않습니다. 연결이 끝날 때까지 계정과 함께 보관하고, 보내신 각 메시지와 함께 암호화해 30일 동안 보관합니다), 그리고 연결한 개인 에이전트.",
        "본인의 말에서 저장한 대화 선호·기한이 있는 생활 맥락 등의 비공개 기억과 미해결 질문. 기억을 저장할 때마다 알리며, 무엇을 기억하는지 묻거나 잊어 달라고 할 수 있습니다. 기억은 예약 규칙을 바꾸지 않고 요청자에게 공유되지 않습니다.",
      ],
      paragraphs: ["호스트가 되면 다음을 수집합니다."],
      title: "호스트",
    },
    {
      id: "requesters",
      items: [
        "예약 링크와 미팅 상태를 보내기 위한 이름과 이메일 주소.",
        "요청 내용과 어시스턴트와의 대화.",
        "Continue with Google을 선택한 경우: Google 이름과 이메일, 그리고 허용한 경우에만 캘린더와 그 일정에 대한 읽기 전용 접근. 일정은 비어 있는 시간을 찾고 본인의 이동을 계획하는 데, 그리고 KakaoTalk 단체방에서 잡는 모임에서는 본인 화면의 시간표에 보여 주는 데만 쓰며, 호스트나 어떤 에이전트에게도 보여 주지 않습니다.",
        "캘린더 스크린샷을 올린 경우: 이미지가 OpenAI로 전송되어 화면에 보이는 빈 시간대를 제안합니다. 이미지와 추출된 일정 내용은 요청에 저장하지 않으며, 직접 검토하고 확인한 시간대만 저장합니다. 처리되기를 원하지 않는 세부 정보는 올리지 마세요.",
        "이메일로 요청한 경우: 서비스와 주고받은 이메일 스레드의 메시지.",
      ],
      paragraphs: ["호스트에게 미팅을 요청하면 다음을 수집합니다."],
      title: "호스트와 미팅을 잡는 분",
    },
    {
      id: "email-meetings",
      items: [
        "호스트와 스레드에 있는 각 사람의 이메일 주소와 이메일 헤더의 이름(암호화)과, 이후 답장을 맞춰 보기 위한 각 주소의 키 해시. 이 주소로는 그 스레드 안의 답장만 보냅니다.",
        "스레드 제목(암호화)과, 어시스턴트가 시간을 찾으려고 읽는 호스트 또는 미팅 참여자의 인증된 메시지 본문. 스레드의 다른 사람이 보낸 메시지는 읽지 않습니다.",
        "제안한 시간, 누가 어떤 시간에 동의했는지와 그 동의가 담긴 이메일 메시지, 예약된 일정의 시간과 캘린더 ID. 일정은 참석자를 게스트로 넣어 호스트의 캘린더에 만들며, Google이 참석자에게 초대장을 보냅니다.",
        "이메일 미팅과 위의 모든 기록은 미팅이 중단·만료·취소된 지 30일 뒤, 또는 예약된 일정이 끝난 지 30일 뒤 삭제합니다. 이메일 기록은 아래의 30일 규칙을 따릅니다.",
      ],
      paragraphs: [
        "호스트는 자신이 보내는 이메일에 어시스턴트의 이메일 주소를 참조로 넣을 수 있고, 그러면 어시스턴트가 그 스레드의 사람들과 시간을 찾아 호스트의 캘린더에 예약합니다. 이런 이메일 미팅에 대해 다음을 보관합니다.",
      ],
      title: "호스트가 시작한 이메일 미팅",
    },
    {
      id: "group-rooms",
      items: [
        "단체방에는 저희 계정이 보내는 정해진 메시지에 담긴 것만 알립니다. 모임을 요청한 멤버의 KakaoTalk 이름, 주최자가 있는 모임이면 주최자의 표시 이름(2026년 11월 30일 전에 올린 모임을 맡는 링크라면 그 링크로 모임을 맡은 계정에 대해 Google이 알려 주는 이름), 모임의 목적·길이·날짜와 링크, 주최자가 없는 모임에서 모임을 요청한 멤버가 만날 장소를 말했다면 그 장소, 답할 인원 중 몇 명이 답했는지, 번호를 붙인 후보와 각 후보의 짧은 근거(세 명 이상 답한 뒤로는 몇 명이 가능한지, 목적에 적힌 식사 시간 안인지, 주말인지 평일 저녁인지, 장소가 있는 모임에서 Google로 답한 사람이 세 명 이상이면 그들의 이동 중 너무 오래 걸리거나 추정할 수 없는 것이 없는지. 누가 일정이 있는지나 어디에 있는지는 알리지 않습니다), 그리고 확정된 시간과 장소 또는 Google Meet 링크, 캘린더 파일입니다. 누가 답했는지, 누가 어느 후보에 안 되는지, 누구의 일정·장소·이메일 주소도, 주최자에 관한 그 밖의 어떤 것도 단체방에 알리지 않습니다.",
        "이렇게 잡는 모임은 대부분 주최자가 없습니다. 그러면 모임을 요청한 멤버를 포함해 누구에게도 다른 사람의 답이나 캘린더를 보여 주지 않고, 단체방에는 답한 인원과 모두 되는 시간(없으면 가장 많은 사람이 되는 시간)만 알립니다. 작은 단체방에서는 이 시간으로 누군가 언제 비는지 짐작할 수도 있습니다. Google로 답한 멤버의 캘린더 접근 권한은 답을 보내는 즉시 없애며, 캘린더의 장소는 보관하지 않습니다. 다만 모임을 요청한 멤버가 만날 장소를 말했다면, 그 장소까지 제시간에 갈 수 있는지 확인하는 데만 쓰려고 바쁜 일정의 장소를 보관하고, 누구에게도 보여 주지 않으며 모임과 함께 삭제합니다. 이를 확인하려고 모임 장소와 그 일정들의 장소를 이름이나 일정 제목 없이 Google의 경로 서비스에 보냅니다. 캘린더 일정은 만들지 않습니다. 모임을 요청한 멤버가 시간을 확정하면, Google로 답했거나 직접 칠한 답에 이메일 주소를 입력한 멤버에게 저희 발신 주소에서 캘린더 파일을 첨부한 초대 메일을 한 통씩 보내며, 그 밖의 이메일은 보내지 않습니다. 모임 날짜가 끝나고 30일 뒤 입력한 이메일 주소를 포함한 모두의 답과 주최자 해시와 함께 모임을 삭제합니다. 모임을 요청한 멤버가 요청을 받을 수 있는 저희 호스트라면 모임은 그 호스트의 것이 되며, 다른 그룹 모임의 주최자와 같은 것을 봅니다. 답한 사람의 이름과 각 후보에 안 되는 사람의 이름은 보지만, 그 사람들의 일정이나 장소는 보지 않습니다. 2026년 11월 30일까지는 저희가 모르는 멤버에게 모임을 맡는 링크를 대신 보냈고, 그 링크에서 가장 먼저 로그인한 사람이 주최자가 되었습니다. 그때 올린 링크는 만료될 때까지 쓸 수 있습니다. 모임을 요청한 멤버는 단체방에서 모임을 취소할 수 있습니다.",
        "멤버는 호스트와 미팅을 잡는 분처럼 Google로 답하거나(위 참고), 로그인하지 않고 가능한 시간을 직접 칠해 답할 수 있습니다. 직접 칠한 답에는 입력한 이름과 칠한 시간을 보관하며, 모임 날짜의 나머지 시간은 모두 안 되는 시간으로 봅니다. 그 모임 링크에 대해 브라우저에 무작위 코드를 담은 쿠키(fmat_paint, 60일)를 두고 저희는 그 단방향 해시만 보관하므로, 그 브라우저에서만 답을 고칠 수 있습니다. Google로 답하는 멤버가 답을 보내기 전에는 본인 화면의 시간표에 각 캘린더 일정이 제목과 함께 보여, 어느 칸이 어떤 일정인지 알고 그 일정을 되는 시간으로 바꿀 수 있습니다. 본인의 캘린더 목록도 캘린더마다 일정과 함께(최대 20개) 불러와, 캘린더를 체크하면 바로 시간표에 보이며, 답에는 체크한 캘린더만 들어갑니다. 이 제목은 그 화면을 위해서만 Google에서 읽으며, 그 멤버가 직접 Google로 로그인해 브라우저에 둔 쿠키(fmat_room_titles, 그 답에만 맞는 단방향 코드)가 있는 동안에만 읽습니다. 이 쿠키는 아래 fmat_room_google 쿠키와 같은 60일 동안 유지되며, 멤버가 자기 화면에서 ‘이 브라우저에서 로그아웃’을 누르면 그 브라우저에서 두 쿠키가 모두 지워지고 답은 그대로 남습니다. 쿠키가 없으면, 예를 들어 아래 fmat_room_google 쿠키 때문에 그 답으로 이동한 같은 브라우저의 다른 사람에게는, 제목 없이 일정만 보이고 구글로 다시 계속하라는 안내가 나옵니다. 이때도 멤버의 목록에 있는 모든 캘린더의 일정 시간은 본인 시간표처럼 보입니다. 제목은 저장하거나 분석 도구로 보내지 않으며, 주최자, 모임을 요청한 멤버, 다른 멤버나 단체방에 보여 주지 않습니다. 답을 보낸 뒤에는 보낸 시간만 보입니다. 어느 쪽으로 답해도 그 모임에 대해 이 브라우저를 표시하는 쿠키(fmat_room_google, 또는 fmat_painted_ 뒤에 모임별 코드)를 두어, 같은 브라우저에 다른 방법을 권하지 않습니다. Google 쪽 쿠키에는 내 답의 주소가 담겨 있어, 같은 브라우저에서는 Google 화면을 다시 거치지 않고 그 답을 엽니다. 직접 칠한 답에는 모임 초대를 받기 위해 입력한 이메일 주소도 보관할 수 있습니다. 이 주소는 그 용도로만 씁니다. 주최자가 있든 없든 시간이 확정되면 저희 발신 주소에서 캘린더 파일을 첨부한 초대 메일을 직접 한 통 보내며, 한 주소에는 하루에 이런 초대를 세 통까지만 보냅니다. 이 주소를 주최자의 캘린더 일정에 넣지 않고, 주최자, 모임을 요청한 멤버, 다른 멤버나 단체방에 보여 주지 않으며, 확인된 주소로 다루지 않고, 분석 도구로 보내지 않습니다. 답을 고칠 때 바꾸거나 지울 수 있습니다. 이메일 주소가 없는 직접 칠한 답은 초대를 받지 않고, 단체방의 확정 메시지와 캘린더 파일만 받습니다. 주최자가 있는 모임이면 주최자에게 입력한 이름이 직접 칠한 답으로 표시됩니다. 직접 칠한 답은 모임의 다른 답과 같이 보관하고 삭제합니다.",
      ],
      paragraphs: ["2026년 11월 30일부터 저희 KakaoTalk 계정이 들어가 있는 단체방의 멤버는 그 방에서 어시스턴트에게 그룹 모임을 잡아 달라고 할 수 있습니다."],
      title: "KakaoTalk 단체방에서 잡는 모임",
    },
    {
      id: "calendar",
      paragraphs: [
        "캘린더 접근은 요청한 미팅의 일정을 잡는 데만 씁니다. 호스트의 비공개 일정, 규칙, 메모는 미팅을 요청한 분에게 보이지 않고, 요청한 분의 캘린더도 호스트에게 보이지 않습니다. 양쪽 모두 제안된 시간과 합의된 미팅만 봅니다.",
        "요청한 분의 캘린더 접근은 한 요청에만 유효하며, 요청이 닫히거나 링크가 만료되거나 Disconnect를 누르면 삭제합니다. 본인 계정에 로그인한 채 요청하면 그 계정의 Google 연결을 대신 쓰며, 이 연결은 Google 연결을 끊거나 계정을 삭제할 때까지 유지됩니다. 호스트는 언제든 Google 연결을 끊을 수 있습니다.",
      ],
      title: "캘린더를 쓰는 방식",
    },
    {
      id: "google",
      links: [{ href: GOOGLE_POLICY, label: "Google API 서비스 사용자 데이터 정책" }],
      paragraphs: [
        "Find Me a Time이 Google API에서 받은 정보를 사용하고 다른 앱으로 전송하는 방식은 Limited Use 요건을 포함한 Google API 서비스 사용자 데이터 정책을 따릅니다.",
        "Google 사용자 데이터는 이 페이지에 적힌 일정 조율 기능에만 쓰며, 그 기능에 필요한 만큼만 공유합니다. 상대방에게는 일정 조율에 필요한 이름, 이메일 주소, 미팅 정보(제안된 시간, 합의된 미팅과 그 캘린더 초대)만 보이고, 그 밖에는 서비스를 운영하는 아래 업체에만 전달합니다. 광고에 쓰지 않으며, 범용 AI나 머신러닝 모델을 개발하거나 개선하거나 학습시키는 데 쓰지 않습니다.",
      ],
      title: "Google 사용자 데이터",
    },
    {
      id: "processors",
      items: [
        "Supabase(데이터베이스와 로그인), Vercel(호스팅). 미국에 있습니다.",
        "어시스턴트를 실행하고 선택적으로 올린 캘린더 스크린샷을 읽는 OpenAI. 저장을 끈 상태로 호출하며, OpenAI API 약관에 따라 모델 학습에 쓰이지 않습니다. OpenAI는 남용 감시를 위해 최대 30일 보관할 수 있습니다. OpenAI와 무보관 계약은 맺지 않았습니다.",
        "로그인과 캘린더를 위한 Google.",
        "no-reply@findmeatime.com에서 거래 이메일을 보내고 도메인을 운영하는 Cloudflare.",
        "이메일로 시작한 요청과 호스트가 시작한 이메일 미팅의 스레드를 보관하는 AgentMail, iMessage와 WhatsApp 대화를 전달하는 Photon.",
        "SMS를 연결한 분의 경우: 저희가 운영하는 한국 SIM이 꽂힌 Android 폰인 게이트웨이 폰이 저희 문자 메시지를 보내고 받습니다. 통신사가 문자를 전달하며, SMS는 종단 간 암호화되지 않으므로 통신사는 내용을 읽을 수 있습니다. SMS Gate의 클라우드 서비스는 저희가 보내는 문자를 게이트웨이 폰에 넘겨 줍니다. SMS Gate의 종단 간 암호화를 켜 두면 저희가 보내는 문자와 번호는 암호화된 채로 클라우드에 도착합니다. 보내신 문자는 게이트웨이 폰에서 저희 서비스로 바로 오며 SMS Gate의 클라우드를 거치지 않습니다. 게이트웨이 폰의 메시지 앱과 SMS Gate 앱은 문자의 사본을 따로 보관합니다.",
        "웹 앱과 어시스턴트가 어떻게 쓰이는지 측정하는 PostHog. 브라우저에서는 예약 링크, 코드, 쿼리를 지운 열어 본 페이지, 클릭과 스크롤(어떤 요소인지만, 그 글자는 제외), 페이지 로딩 시간, 페이지 오류, 유입된 사이트, 브라우저와 기기 종류, IP 주소로 추정한 대략적인 위치, 그리고 모든 글자와 입력값, 이미지를 가린 페이지 배치와 클릭의 녹화를 받습니다. 재방문을 구분하려고 자사 쿠키와 로컬 저장소(ph_*)를 설정합니다. 호스트로 로그인하면 이를 호스트 계정 ID, 핸들, 가입일, 연결한 메시징 채널, 캘린더 연결 여부와 연결합니다. 서버에서는 요청 시작, 예약 확정이나 취소, 채널로 받은 메시지, 어시스턴트가 쓴 도구처럼 어떤 동작이 있었는지만 내용 없이 받습니다. 대화, 메시지, 캘린더, 이름, 이메일 주소, 전화번호는 받지 않습니다. PostHog는 이 데이터를 미국에 저장하고, 이벤트는 최대 1년, 녹화는 30일 동안 보관합니다.",
        "KakaoTalk을 연결한 호스트의 경우 Kakao와 저희 중계폰. Kakao는 호스트와 저희 KakaoTalk 계정 사이의 대화를 전달하고, 저희 중계폰(그 계정에 로그인된, 저희가 운영하는 Android 휴대폰)은 호스트의 메시지를 읽고 답장을 보냅니다. 중계폰의 KakaoTalk 앱은 저희 KakaoTalk 계정이 있는 동안 연결한 모든 호스트의 대화 기록을 보관합니다. 중계 앱 자체는 저희 서비스가 메시지를 받은 뒤 메시지 내용을 남기지 않습니다. 연결을 해제하거나 stop을 보내면 이후 메시지는 모두 멈춥니다.",
        "저희 KakaoTalk 계정이 들어가 있는 KakaoTalk 단체 채팅방. 그 계정에 로그인된, 저희가 운영하는 Mac(중계 컴퓨터)은 단체방 멤버들의 텍스트 메시지를 모두 저희 서비스로 보내며, 보낸 사람의 KakaoTalk 사용자 ID와 이름, 단체방 이름도 함께 보냅니다. 단체방의 멤버 수와 오픈채팅인지 여부도 보내며 이는 단체방 기록에 보관하고, 멤버가 바뀔 때는 멤버들의 KakaoTalk 사용자 ID도 보내는데 저희 서비스는 이를 확인만 하고 보관하지 않습니다. 어시스턴트를 이름으로 부르는 메시지에는 단체방에 답장하며, 이 메시지는 지난번 호출 이후 단체방의 다른 메시지와 함께 어시스턴트의 모델로 전달됩니다. 어시스턴트를 부르지 않은 메시지는 이 목적으로만 최대 24시간 보관합니다. 호출과 함께 보낸 메시지는 그 단체방과 어시스턴트의 대화 기록이 되며, 단체방의 마지막 호출 후 30일 뒤 삭제합니다. 단체방 모임 기능이 켜져 있으면, 어시스턴트가 호출에 답하는 동안 그 호출의 내용, 보낸 사람의 KakaoTalk 이름, KakaoTalk 사용자 ID의 키 해시, 단체방 이름도 보관하고, 답을 보내면 지우며 길어도 24시간 뒤에는 지웁니다. 모임이 없는 단체방에서는 어시스턴트의 답 대신 호출이 모임을 시작합니다. 이때 모델이 호출 내용을 읽고, 호출에 없는 조건은 그 전에 보관한 단체방 메시지에서 모임의 목적, 길이, 날짜, 인원만 읽으며, 호출까지 보관한 단체방 메시지는 그 뒤 삭제합니다. 날짜가 없는 호출은 모임을 시작하지 않고 날짜를 되묻습니다. 이때 그 호출과 그 전의 메시지는 날짜를 알려 주는 다음 호출이 쓸 수 있도록 단체방의 보관 메시지로 최대 24시간 남습니다. 약속과 무관한 것을 묻는 호출은 어시스턴트가 답하며 모임을 시작하지 않습니다. 호출로 모임을 시작한 멤버는 그 해시로 모임의 주최자로 보관하고, 단체방에 이미 보이는 그 KakaoTalk 이름은 저희 계정이 그 단체방 메시지에서 모임을 확정하거나 취소할 사람으로 부르는 데에만 쓰도록, 모임이 확정되거나 취소될 때까지, 확정 없이 날짜가 지난 모임이면 그 단체방이 다음에 저희 계정을 부를 때까지 암호화해 모임과 함께 보관합니다. 이 이름은 그 단체방의 메시지와 어시스턴트가 보는 모임 정보에만 쓰고, 호스트에게 보내는 알림, 모임 페이지, 분석 도구에는 넣지 않습니다. 그 멤버가 단체방에서 Thyme 맞아를 보내 모임을 맡은 구글 계정이 본인 것이라고 확인하면, 같은 해시로 그 계정에 연결해 보관하며, 호스트가 연결된 앱에서 지울 때까지 보관합니다. 멤버가 말로 시간 확정, 모임 취소, 어시스턴트 중단처럼 되돌릴 수 없는 일을 요청하면 이후 메시지에서 확인을 받으며, 이를 위해 그 멤버의 KakaoTalk 사용자 ID의 키 해시, 요청한 내용, 해당 모임을 메시지 내용 없이 암호화해 보관합니다. 확인에는 10분 동안만 쓰고, 모임이 확정되거나 취소될 때 또는 길어도 24시간 뒤에 지웁니다. 단체방의 누구든 저희 계정을 내보낼 수 있으며, 그러면 이후 메시지는 모두 멈춥니다.",
      ],
      paragraphs: ["다음 업체가 저희를 대신해 데이터를 처리합니다. 어시스턴트는 대화 상대가 볼 수 있는 내용만 보며, 예약 링크와 코드는 먼저 지웁니다."],
      title: "데이터를 처리하는 곳",
    },
    {
      id: "sms",
      paragraphs: [
        "호스트로서 또는 요청 하나의 소식을 받으려고 SMS를 연결할 때는, Find Me a Time의 미팅 알림과 어시스턴트 답장을 문자 메시지(SMS)로 받는 데 동의하는 체크박스를 선택한 뒤 코드를 문자로 보내 주시면 됩니다. 체크박스는 처음에 선택되어 있지 않고, 선택하지 않으면 코드를 드리지 않습니다. 번호를 묻지 않으며, 저희가 먼저 문자를 보내지 않습니다. iMessage나 WhatsApp을 연결하려고 휴대폰 번호를 입력할 때도 같은 동의를 묻는 별도의 체크박스가 있지만, 선택하지 않아도 번호를 연결할 수 있으며 그 선택은 보관하지 않습니다.",
        "SMS로 번호가 연결되면 동의 기록을 보관합니다: 번호를 키로 해시한 값(번호 자체는 저장하지 않습니다), 호스트와 게스트 중 어느 쪽으로 연결했는지, 동의 문구의 버전, 동의한 시각, 연결이 언제 왜 끝났는지. 동의의 증거로 연결이 끝난 뒤 4년 동안 보관하고, 그 뒤 삭제합니다.",
        `메시지 빈도는 달라질 수 있습니다. 메시지 및 데이터 요금이 부과될 수 있습니다. 저희가 보낸 문자에 STOP(또는 수신거부)으로 답하면 수신이 중단되고, HELP로 답하거나 ${SUPPORT_ADDRESS}로 문의하면 도움을 받을 수 있습니다.`,
        "휴대폰 정보는 판촉이나 마케팅 목적으로 제3자에게 판매하거나 공유하지 않습니다. SMS 수신 동의 정보와 동의 여부는 이 페이지에 적힌 다른 모든 공유에서 제외됩니다. 저희 문자 메시지를 전달하는 SMS Gate와 통신사에만 공유하며, 그 메시지를 보내는 것과 관계없는 목적으로는 공유하지 않습니다.",
      ],
      title: "문자 메시지(SMS)",
    },
    {
      id: "protection",
      items: [
        "서비스와의 모든 연결은 HTTPS(TLS)를 쓰며, 브라우저가 암호화 없이 접속하지 않도록 지시합니다.",
        "Google 로그인과 캘린더 토큰은 저장 전에 AES-256-GCM으로 암호화하며, 키는 데이터베이스 밖에 둡니다.",
        "예약 링크와 링크 코드는 단방향 해시로만 저장하므로, 데이터베이스에는 링크 자체가 남지 않습니다.",
        "데이터는 공개 데이터베이스 API가 노출하지 않는 스키마에 있습니다. 저희 서버만 읽고 쓰며, 모든 동작 전에 요청한 사람을 확인합니다. 호스트와 요청자는 각자 자신의 기록에만 접근할 수 있습니다.",
        "데이터베이스와 호스팅 업체는 저장된 데이터를 암호화합니다. 운영 환경 접근은 서비스를 운영하는 팀원으로 제한하며, 운영자가 실행한 복구와 삭제는 모두 기록합니다.",
        "AI 어시스턴트에 텍스트를 보내기 전에 예약 링크와 코드를 지우며, 어시스턴트는 대화 상대가 볼 수 있는 내용만 봅니다.",
      ],
      paragraphs: ["Google 사용자 데이터를 포함한 데이터를 다음과 같이 보호합니다."],
      title: "데이터 보호",
    },
    {
      id: "retention",
      items: [
        "닫힌 요청(확정, 거절, 철회, 만료)과 대화를 포함한 그 아래 모든 기록: 닫힌 뒤 90일이 지나면 삭제합니다.",
        "본인 계정에 로그인한 채 보낸 요청과 그 대화: 요청 목록에 보이도록 계정이 있는 동안 보관합니다. 계정을 삭제하면 그 요청은 위의 90일 규칙을 따릅니다.",
        "호스트 페이지에서 시작했지만 완성하지 않은 초안: 24시간 뒤 삭제합니다.",
        "이메일 스레드, iMessage, SMS, KakaoTalk 기록: 30일 뒤 삭제합니다. 여기에는 iMessage, WhatsApp, SMS, KakaoTalk 1:1 대화로 저희에게 보내신 각 메시지의 내용도 암호화해 포함되며, 저희가 잘못 처리한 메시지를 확인하고 다시 처리할 수 있도록 이 30일 동안 보관합니다. 단체방 메시지는 위에 적은 대로만 보관합니다. SMS 동의 기록: 연결이 끝나고 4년 뒤 삭제합니다.",
        "메신저가 Find Me a Time 계정에 연결되지 않은 분이 iMessage, WhatsApp, SMS, KakaoTalk으로 보낸 메시지: 연결 문제를 고칠 수 있도록 그 내용을 암호화해 최대 7일 동안 보관하며, 보낸 분의 번호, 이름, 대화방은 함께 보관하지 않습니다. 서비스 밖에 보관하는 키로 저희 운영자만 읽을 수 있고, 기간이 지나면 삭제합니다. 단체방 메시지와 연결된 계정의 메시지는 이렇게 보관하지 않습니다.",
        "중복 동작을 막고 한도를 지키기 위한 기록: 30일 뒤, 어시스턴트 비용 기록은 90일 뒤 삭제합니다.",
        "계정과 설정: 설정에서 삭제를 요청하면 7일 뒤 삭제합니다.",
        "비공개 기억은 잊어 달라고 하거나 기한이 지나거나 계정이 삭제될 때까지 보관합니다. 해결된 질문의 내용은 지웁니다. 재처리 방지용 내용 없는 키는 계정 삭제까지 남을 수 있으며, 기억을 잊는 것은 대화 기록이나 제공자 측 사본을 지우는 뜻은 아닙니다.",
      ],
      paragraphs: [
        "저희 데이터베이스 밖의 사본은 이 규칙으로 지워지지 않습니다: 호스트 캘린더의 일정, 본인 메일함의 이메일, AgentMail의 스레드, 휴대폰의 메시지, Kakao 서버와 저희 중계폰에 남는 KakaoTalk 대화 기록, 저희 SMS 게이트웨이 폰과 SMS Gate 기록에 남는 문자, OpenAI의 남용 감시 기록, 호스팅 업체에 있는 대화 런타임의 세션 기록.",
      ],
      title: "보관 기간",
    },
    {
      id: "deletion",
      paragraphs: [
        `호스트든 다른 사람에게 미팅을 요청만 하든, 설정의 계정 삭제에서 핸들(핸들이 없으면 Google 주소)을 입력해 계정을 삭제할 수 있습니다. 삭제는 7일 뒤 진행되며, 그 전에 다시 로그인하면 취소됩니다. 예약, 취소, 삭제 완료 때마다 이메일로 알려 드립니다. 계정 데이터, 요청 기록, Google 연결, 로그인을 삭제합니다. 받은 요청 중 진행 중인 요청은 닫은 뒤 게스트에게 이메일로 알리며, 호스트로서 잡은 미팅은 캘린더에 그대로 남습니다. 다른 호스트에게 보낸 요청 중 진행 중인 요청은 철회하고, 아직 시작하지 않은 확정 미팅은 취소해 일정을 지우고 호스트에게 알립니다. 다른 사람이 가져가지 못하도록 쓰던 핸들만 남깁니다.`,
        `로그인할 수 없거나 요청 삭제를 원하면 저희와 쓰는 주소에서 ${SUPPORT_ADDRESS}로 요청해 주세요. 요청의 경우 요청과 그 대화를 삭제합니다.`,
      ],
      title: "데이터 삭제",
    },
    {
      id: "never",
      paragraphs: ["데이터를 판매하거나 광고를 보여 주거나 AI 모델 학습에 쓰지 않습니다. 휴대폰 정보를 판촉이나 마케팅 목적으로 제3자에게 판매하거나 공유하지 않습니다. 호스트가 명시적으로 승인하지 않으면 아무것도 예약되지 않습니다."],
      title: "하지 않는 일",
    },
  ],
  title: "개인정보와 데이터",
  updated: "최종 수정 2026-12-13",
};

export default function Page({ searchParams }: { readonly searchParams: LegalSearchParams }) {
  return <LegalPage en={EN} ko={KO} searchParams={searchParams} />;
}
