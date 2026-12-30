import { activatedWelcomeEmail } from "./templates.js";

// Una reserva CLAIMED proviene exclusivamente de la RPC de activación.
// No se reintenta SMTP, tampoco si el resultado es incierto.
/** @param {{reservation: any, send: (message: any) => Promise<{accepted: boolean|null, providerId: string|null}>, finish: (id: number, result: {accepted: boolean|null, providerId: string|null}) => Promise<boolean>, log?: (event: string) => void}} options */
export async function dispatchActivationWelcome({ reservation, send, finish, log = (_event) => {} }) {
  if (!reservation?.outbox_id || !reservation?.profile?.correo) return "NOT_RESERVED";
  let result = { accepted: false, providerId: null };
  try {
    result = await send({
      kind: "ACTIVATED_WELCOME", to: reservation.profile.correo,
      idempotencyKey: "faro-activated-welcome-" + reservation.outbox_id,
      ...activatedWelcomeEmail(reservation.profile)
    });
  } catch (error) {
    if (error instanceof Error && error.message === "email_delivery_uncertain") result.accepted = null;
    log("activation_welcome_delivery_error");
  }
  try {
    if (await finish(reservation.outbox_id, result) !== true) throw new Error("finish_failed");
  } catch {
    log("activation_welcome_result_not_recorded");
    return "NOT_RECORDED";
  }
  return result.accepted === true ? "SENT" : result.accepted === false ? "FAILED" : "UNCERTAIN";
}
