import { describe, expect, it } from "vitest";
import { emailFromText, guestNameFromText } from "./guest-intake-text";

describe("guestNameFromText", () => {
  it.each([
    ["내 이름은 조유진", "조유진"],
    ["제 이름은 조유진입니다", "조유진"],
    ["제 이름은 조유진이에요.", "조유진"],
    ["제 이름은 유진이에요", "유진"],
    ["이름은 박하나예요!", "박하나"],
    ["제 이름은 하나예요", "하나"],
    ["제 이름은 조유진이라고 해요", "조유진"],
    ["제 이름은 조유진입니다. 만나서 반갑습니다", "조유진"],
    ["저는 조유진입니다", "조유진"],
    ["저는 조유진이에요", "조유진"],
    ["저는 조유진", "조유진"],
    ["전 조유진이라고 합니다", "조유진"],
    ["조유진입니다", "조유진"],
    ["조유진이에요", "조유진"],
    ["조유진이예요", "조유진"],
    ["하나예요", "하나"],
    ["조유진이라고 해요", "조유진"],
    ["안녕하세요 조유진입니다", "조유진"],
    ["안녕하세요, 저는 조유진이에요.", "조유진"],
    ["My name is Ada Lovelace", "Ada Lovelace"],
    ["my name's Ada", "Ada"],
    ["My name is Ada Lovelace.", "Ada Lovelace"],
    ["I'm Ada", "Ada"],
    ["I am Ada Lovelace", "Ada Lovelace"],
    ["This is Ada Lovelace, nice to meet you", "Ada Lovelace"],
    ["Hi, I'm Ada!", "Ada"],
    ["Hello this is Eunwoo Lee", "Eunwoo Lee"],
    ["Mary-Jane O'Neil", "Mary-Jane O'Neil"],
  ])("takes the name in %j", (text, expected) => {
    expect(guestNameFromText(text)).toBe(expected);
  });

  it.each(["조유진", "김예요", "이예요", "김이에요", "유진", "Ada Lovelace", "전혜진", "제갈공명", "나영석", "난초", "Yujin."])(
    "keeps the bare name %j as sent",
    (text) => {
      expect(guestNameFromText(text)).toBe(text);
    },
  );

  it("does not strip a real name's last syllable", () => {
    expect(guestNameFromText("제 이름은 김예요")).toBe("김예요");
    expect(guestNameFromText("저는 김예요")).toBe("김예요");
    expect(guestNameFromText("전혜진입니다")).toBe("전혜진");
    expect(guestNameFromText("나영석이에요")).toBe("나영석");
  });

  it.each(["", "   ", "안녕하세요", "Hi!", "저는 내일 오후에 시간 있어요", "I am looking for a time to meet next week sometime", "제 이름은"])(
    "finds no name in %j",
    (text) => {
      expect(guestNameFromText(text)).toBeNull();
    },
  );

  it("leaves an address for the caller's check", () => {
    expect(guestNameFromText("a@b.com")).toBe("a@b.com");
    expect(guestNameFromText("My name is a@b.com")).toBe("a@b.com");
  });
});

describe("emailFromText", () => {
  it.each([
    ["a@b.com", "a@b.com"],
    ["  Ada.Lovelace+x@Example.co.kr ", "Ada.Lovelace+x@Example.co.kr"],
    ["제 이메일은 a@b.com 이에요", "a@b.com"],
    ["제 이메일은 a@b.com이에요.", "a@b.com"],
    ["My email is ada@example.com, thanks!", "ada@example.com"],
    ["ada@example.com ada@EXAMPLE.com", "ada@example.com"],
    ["메일: <ada@example.com>", "ada@example.com"],
  ])("finds the address in %j", (text, expected) => {
    expect(emailFromText(text)).toBe(expected);
  });

  it.each(["", "이메일이 없어요", "a@b", "ada at example.com", "a@b.com 아니면 c@d.com", "ada@example.com or grace@example.com"])(
    "finds no single address in %j",
    (text) => {
      expect(emailFromText(text)).toBeNull();
    },
  );
});
