import { isTauri } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import type { AlertNotificationCandidate } from "../alerts/AlertService";

export type NotificationPermissionStatus = "granted" | "not_granted" | "unsupported";

export class NotificationService {
  async getPermissionStatus(): Promise<NotificationPermissionStatus> {
    if (!canUseNotifications()) {
      return "unsupported";
    }

    try {
      return (await isPermissionGranted()) ? "granted" : "not_granted";
    } catch {
      return "not_granted";
    }
  }

  async requestPermission(): Promise<boolean> {
    if (!canUseNotifications()) {
      return false;
    }

    try {
      if (await isPermissionGranted()) {
        return true;
      }

      return (await requestPermission()) === "granted";
    } catch {
      return false;
    }
  }

  async sendAlert(candidate: AlertNotificationCandidate): Promise<boolean> {
    return this.send(candidate.title, candidate.body);
  }

  async send(title: string, body: string): Promise<boolean> {
    if (!canUseNotifications()) {
      return false;
    }

    try {
      if (!(await isPermissionGranted())) {
        return false;
      }

      await Promise.resolve(
        sendNotification({
          title,
          body
        })
      );
      return true;
    } catch {
      return false;
    }
  }
}

function canUseNotifications(): boolean {
  return isTauri() || (typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__ ?? window.__TAURI__));
}
