// The SMS consent checkbox's text (#488, sms-channel design 5) and its
// version. The service refuses an SMS link attempt that does not carry the
// current version and records it with the time (D6), so a changed text must
// get a new version: sms-consent.test.ts checks that the version is the first
// twelve hex digits of the text's SHA-256. Browser-safe.

export const SMS_CONSENT_TEXT =
  "By checking this box, you agree to receive meeting notifications and assistant replies by text from Find Me a Time. Message frequency may vary. Message and data rates may apply. Reply STOP to opt out. Reply HELP for help. We will not share mobile information with third parties for promotional or marketing purposes.";

export const SMS_CONSENT_VERSION = "90edf50f1dcd";

// The sentence the SMS card shows before the code (D11).
export const SMS_PRIVACY_NOTE = "SMS is not end-to-end encrypted, and your carrier's message and data rates may apply.";
