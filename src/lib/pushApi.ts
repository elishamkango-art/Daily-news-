import axios from "axios";
import type { BriefingTime, CategorySlug } from "../types";
import { envCheck } from "./env";

export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushRequest {
  action: "subscribe" | "update" | "unsubscribe";
  subscription: PushSubscriptionJson;
  categories?: CategorySlug[];
  briefing_time?: BriefingTime;
  enabled?: boolean;
}

/** Sends a request to the `push-subscribe` Edge Function. Throws a readable Error on failure. */
export async function callPushSubscribe(request: PushRequest): Promise<void> {
  const env = envCheck.env;
  if (!env) throw new Error("The app is not connected to Supabase yet.");
  try {
    await axios.post(`${env.supabaseUrl}/functions/v1/push-subscribe`, request, {
      timeout: 15000,
      headers: { apikey: env.supabaseAnonKey, "Content-Type": "application/json" },
    });
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (!error.response) throw new Error("Could not reach the notification service. Check your connection.");
      if (error.response.status === 404 && request.action !== "subscribe") throw new Error("This device is no longer registered. Turn notifications off and on again.");
      if (error.response.status === 404) throw new Error("The push-subscribe function is not deployed yet. See docs/DEPLOYMENT.md.");
      if (error.response.status === 400) throw new Error("The notification service rejected this device's subscription.");
    }
    throw new Error("The notification service had a problem. Please try again later.");
  }
}
