fn main() {
    // Read the app's capability directly so synced AppleDouble metadata is ignored.
    println!("cargo:rerun-if-changed=capabilities/default.json");
    let attributes = tauri_build::Attributes::new()
        .capabilities_path_pattern("./capabilities/default.json");
    tauri_build::try_build(attributes).expect("failed to configure the Manga Chapter Builder build");
}
