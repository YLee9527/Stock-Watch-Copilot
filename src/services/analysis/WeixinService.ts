import { invoke } from "@tauri-apps/api/core";
export interface WeixinStatus {
  connected: boolean; enabled: boolean; results: boolean; commands: boolean;
  conversationReady: boolean; error: string; failedMessages: number;
}
export const weixin = {
  status: () => invoke<WeixinStatus>("weixin_status"),
  login: () => invoke<{ content: string; expiresIn: number }>("weixin_login_start"),
  poll: (verifyCode?: string) => invoke<{ status: string }>("weixin_login_poll", { verifyCode: verifyCode ?? null }),
  configure: (settings: Pick<WeixinStatus, "enabled" | "results" | "commands">) => invoke<void>("weixin_configure", settings),
  disconnect: () => invoke<void>("weixin_disconnect"),
  test: () => invoke<void>("weixin_test"),
};
