// Hides the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `Rig.exe --mcp`: a Claude app started Rig as its MCP server, so this process only relays to the running Rig.
    if let Some(session) = rig_lib::mcp::bridge_args(std::env::args().skip(1)) {
        std::process::exit(rig_lib::mcp::bridge(session));
    }
    // Rig is open already, maybe with only its icon by the clock: that one's window shows, and this copy is done.
    if rig_lib::mcp::show_running() {
        return;
    }
    rig_lib::run()
}
