// The notice a Google return names in its query (?google=…), or null. Only a
// notice the page defines counts: a name such as "__proto__" or "toString" is
// not one, so it can never put an object where text belongs.
export function noticeOf<T>(notices: Readonly<Record<string, T>>, name: string | null): T | null {
  return name && Object.hasOwn(notices, name) ? notices[name]! : null;
}
