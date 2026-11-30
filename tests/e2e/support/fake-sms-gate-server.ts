import { startFakeSmsGate } from "../../integration/support/fake-sms-gate";

// The browser tests' SMS Gate: the stand-in cloud API on a fixed port, so the
// app started by Playwright (with SMSGATE_API_URL pointed here) never texts
// anyone (sms-channel task 3.3). Run with `npx tsx`.
const port = Number(process.env.FAKE_SMSGATE_PORT ?? "3107");
const fake = await startFakeSmsGate({ port });
console.log(`Fake SMS Gate listening at ${fake.baseUrl}`);
