use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
fn save_pdf_to_downloads(
    app: AppHandle,
    filename: String,
    bytes: Vec<u8>,
    open_after_save: bool,
) -> Result<String, String> {
    let downloads_dir = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    let path = downloads_dir.join(filename);

    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;

    if open_after_save {
        app.opener()
            .open_path(path.to_string_lossy().to_string(), None::<&str>)
            .map_err(|error| error.to_string())?;
    }

    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn save_html_report_to_downloads(
    app: AppHandle,
    filename: String,
    html: String,
    open_after_save: bool,
) -> Result<String, String> {
    let downloads_dir = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    let path = downloads_dir.join(filename);

    std::fs::write(&path, html).map_err(|error| error.to_string())?;

    if open_after_save {
        app.opener()
            .open_path(path.to_string_lossy().to_string(), None::<&str>)
            .map_err(|error| error.to_string())?;
    }

    Ok(path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        tauri_plugin_sql::Migration {
            version: 1,
            description: "create_local_tables",
            sql: "
      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        allowed_meal_types TEXT NOT NULL,
        servings REAL NOT NULL,
        notes TEXT
      );

      CREATE TABLE IF NOT EXISTS recipe_ingredients (
        recipe_id TEXT NOT NULL,
        ingredient_id TEXT NOT NULL,
        recipe_name TEXT NOT NULL,
        ingredient_name TEXT NOT NULL,
        category TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT NOT NULL,
        PRIMARY KEY (recipe_id, ingredient_id, ingredient_name, unit),
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS weekly_plans (
        week_start TEXT PRIMARY KEY,
        plan_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

    ",
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
        tauri_plugin_sql::Migration {
            version: 2,
            description: "create_weekly_plan_templates",
            sql: "
      CREATE TABLE IF NOT EXISTS weekly_plan_templates (
        id TEXT PRIMARY KEY,
        week_start TEXT NOT NULL,
        person_name TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_weekly_plan_templates_search
        ON weekly_plan_templates (week_start, person_name);
    ",
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            save_pdf_to_downloads,
            save_html_report_to_downloads
        ])
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:meal-planner.db", migrations)
                .build(),
        )
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
