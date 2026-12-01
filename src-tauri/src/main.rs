// No console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod links;
mod session;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(session::AppState::default())
        .invoke_handler(tauri::generate_handler![
            session::list_ports,
            session::connect,
            session::disconnect,
            session::read_codes,
            session::start_live,
            session::stop_live,
            session::add_mark,
            files::list_recordings,
            files::load_recording,
            files::open_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Shindan");
}
