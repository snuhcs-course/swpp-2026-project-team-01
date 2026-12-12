import type { Instrumentation } from "next";

// Unhandled server errors reach the team's Slack channel, throttled (#702).
// Only the route pattern (never the request path, which can hold a link
// token), the router context and the error's class and digest are sent.
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { errorSummary, reportFailure } = await import("@lib/server/ops-alerts");
  await reportFailure({
    details: [`\`${context.routePath}\``, context.routeType, errorSummary(error)],
    key: `request:${context.routePath}`,
    title: "서버 오류",
  });
};
