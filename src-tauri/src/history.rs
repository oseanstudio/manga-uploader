use std::{fs::{self, OpenOptions}, io::Write, sync::Mutex};
use tauri::Manager;

static HISTORY_LOCK: Mutex<()> = Mutex::new(());

fn history_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let directory = app.path().app_data_dir().map_err(|e| e.to_string())?.join("History");
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    Ok(directory.join("chapter-edits.jsonl"))
}

#[tauri::command]
pub fn read_edit_history(app: tauri::AppHandle) -> Result<(String, String), String> {
    let _lock = HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    let path = history_path(&app)?;
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error.to_string()),
    };
    Ok((path.to_string_lossy().into_owned(), text))
}

#[tauri::command]
pub fn append_edit_history(app: tauri::AppHandle, line: String) -> Result<(), String> {
    let _lock = HISTORY_LOCK.lock().map_err(|e| e.to_string())?;
    write_record(&history_path(&app)?, &line)
}

fn write_record(path: &std::path::Path, line: &str) -> Result<(), String> {
    if line.len() > 2_000_000 || line.contains('\n') || line.contains('\r') {
        return Err("Invalid history record.".into());
    }
    let mut file = OpenOptions::new().create(true).append(true).open(path).map_err(|e| e.to_string())?;
    // A leading newline isolates a complete record from an interrupted prior write.
    file.write_all(format!("\n{line}\n").as_bytes()).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_preserves_prior_records_and_isolates_an_interrupted_tail() {
        let path = std::env::temp_dir().join(format!("manga-history-test-{}-{}.jsonl", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::write(&path, "{\"version\":1,\"old\":true}\n{\"partial\":").unwrap();
        write_record(&path, "{\"version\":1,\"new\":true}").unwrap();
        let result = fs::read_to_string(&path).unwrap();
        assert!(result.starts_with("{\"version\":1,\"old\":true}\n{\"partial\":\n"));
        assert!(result.ends_with("{\"version\":1,\"new\":true}\n"));
        assert!(write_record(&path, "{}\n{}").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), result);
        fs::remove_file(path).unwrap();
    }
}
