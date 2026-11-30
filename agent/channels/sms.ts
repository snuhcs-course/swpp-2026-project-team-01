import { defineChannel, POST } from "eve/channels";
import { receiveSmsWebhook } from "../../lib/server/sms-receiver";

// The SMS channel (sms-channel design 2, D3): the gateway phone's webhook,
// checked by its X-Signature, and nothing else. Like the Photon and Telegram
// receivers it stores a deduplicated receipt and its job before acknowledging
// and never starts or continues a session here; the receipt job decides what a
// text may do. vercel.ts routes /sms/* to this service.
export default defineChannel({
  routes: [POST("/sms/webhook", (request) => receiveSmsWebhook(request))],
});
