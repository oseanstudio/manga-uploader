// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod lossless;
mod history;

#[tauri::command]
async fn encode_lossless_webp(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err("Expected image bytes.".into()),
    };
    let output = tauri::async_runtime::spawn_blocking(move || lossless::encode(&bytes))
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(output))
}

#[cfg(feature = "diag")]
#[tauri::command]
fn report(msg: String) {
    println!("DIAG {}", msg);
}

#[cfg(windows)]
fn set_windows_app_identity(identifier: &str) {
    use windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;

    let app_id: Vec<u16> = identifier.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: The UTF-16 buffer is null-terminated and lives through the call.
    let result = unsafe { SetCurrentProcessExplicitAppUserModelID(app_id.as_ptr()) };
    if result < 0 {
        eprintln!("Could not set the Windows taskbar app ID (HRESULT {result:#010x})");
    }
}

fn main() {
    // Use the identical encoder for resumable library migrations and app imports.
    let args: Vec<_> = std::env::args_os().collect();
    if args.get(1).is_some_and(|arg| arg == "--encode-lossless") {
        let result = (|| -> Result<(), String> {
            if args.len() != 4 {
                return Err("Expected input and output paths.".into());
            }
            let input = std::fs::read(&args[2]).map_err(|e| e.to_string())?;
            let output = lossless::encode(&input)?;
            std::fs::write(&args[3], output).map_err(|e| e.to_string())
        })();
        if let Err(error) = result {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }

    let context = tauri::generate_context!();
    // Use the same ID the installer assigns to shortcuts, before creating any window.
    #[cfg(windows)]
    set_windows_app_identity(&context.config().identifier);

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![encode_lossless_webp, history::read_edit_history, history::append_edit_history]);

    #[cfg(feature = "diag")]
    let builder = builder.invoke_handler(tauri::generate_handler![report, encode_lossless_webp, history::read_edit_history, history::append_edit_history]);

    builder
        .run(context)
        .expect("error while running Manga Chapter Builder");
}
