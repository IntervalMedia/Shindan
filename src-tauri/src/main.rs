// No console window in release builds on Windows.
#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

mod applog;
mod files;
mod links;
mod session;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(session::AppState::default())
        .setup(|app| {
            if let Ok(dir) = files::app_dir(app.handle(), "") {
                applog::init(dir);
            }
            Ok(())
        })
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
            session::clear_codes,
            session::consult_probe,
            session::consult_codes,
            session::consult_clear,
            session::consult_stop,
            session::read_tests,
            session::read_cvn,
            session::consult_live_start,
            session::consult_live_stop,
            files::save_file,
            files::delete_recording,
            files::trim_recording,
            files::open_folder,
            files::export_bundle,
            applog::app_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Shindan");
}
