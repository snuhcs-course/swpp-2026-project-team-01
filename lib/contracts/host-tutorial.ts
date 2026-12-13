import { z } from "zod";

export const tutorialAction = z.enum(["approve", "decline", "change", "end"]);

export const tutorialFinishResult = z.object({
  sample: z.literal(true),
  action: tutorialAction.nullish(),
});

export const TUTORIAL_FEEDBACK = {
  en: {
    approve: "You approved the sample request.",
    decline: "You declined the sample request.",
    change: "You requested changes to the sample.",
    end: "You ended the tutorial.",
    complete: "Tutorial complete. Share your booking link and schedule with Thyme!",
    practice: "No calendar event or guest notification was created.",
  },
  ko: {
    approve: "샘플 요청을 승인했어요.",
    decline: "샘플 요청을 거절했어요.",
    change: "샘플 요청에 변경을 부탁했어요.",
    end: "튜토리얼을 종료했어요.",
    complete: "튜토리얼이 끝났어요. 이제 예약 링크로 Thyme와 함께 일정을 잡아보세요!",
    practice: "캘린더 일정이나 게스트 알림은 생성되지 않았어요.",
  },
} as const;

// The tutorial offer says in one line what the tutorial is before asking
// (setup-chat-guidance, issue #377), and the Korean says what the English says:
// a sample request, never a different word for it. The web card shows the
// English offer beside Try it and Skip; linked chats send the host's language.
export const TUTORIAL_TEXT = {
  en: {
    offer: "❓ Practice a sample request: approve or change a pretend guest's booking. No real guest gets a message. Try it?",
    sample: "Sample request",
    guide: "You can approve or decline this request. Ask me for more details or if you want to change anything.",
  },
  ko: {
    offer: "❓ 샘플 요청으로 예약 튜토리얼을 해보실래요? 가상 게스트의 요청을 승인하거나 바꿀 수 있어요. 원하시면 '튜토리얼 해볼래'라고 답변해주세요.",
    sample: "샘플 요청",
    guide: "위 요청에 대해서 승인하거나, 거절하실 수 있어요. 자세한 정보를 원하시거나 조정이 필요하시면 저에게 말해주세요.",
  },
} as const;
