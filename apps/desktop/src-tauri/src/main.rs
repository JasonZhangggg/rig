// Hides the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `Rig.exe --mcp`: a Claude app started Rig as its MCP server, so this process only relays to the running Rig.
    if let Some(session) = rig_lib::mcp::bridge_args(std::env::args().skip(1)) {
        std::process::exit(rig_lib::mcp::bridge(session));
    }
    rig_lib::run()
}
