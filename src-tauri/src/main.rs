// Keep release builds independent of a Windows console; retain debug logs in dev.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    stock_watch_copilot_pro_lib::run()
}
