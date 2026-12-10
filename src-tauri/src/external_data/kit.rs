use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use schemars::{gen::SchemaSettings, JsonSchema};
use serde_json::{json, Value};
use tauri::WebviewWindow;

use super::contract::*;
use super::http::Route;

const GUIDE: &str = include_str!("../../../docs/reference/external-data-kit/guide.md");

macro_rules! docs {
    ($($name:literal),+ $(,)?) => {
        &[$(($name, include_bytes!(concat!("../../../docs/reference/external-data-kit/", $name)).as_slice())),+]
    };
}

const DOCUMENTS: &[(&str, &[u8])] = docs!(
    "README.md",
    "AGENTS.md",
    "llms.txt",
    "llms-full.txt",
    "guide.md",
    "contract-tests.md",
    "CHANGELOG.md",
    "examples/consumer.mts",
    "examples/consumer.py",
    "examples/changes.sh",
    "examples/check-fixtures.mjs",
);

fn schema<T: JsonSchema>() -> Value {
    let mut settings = SchemaSettings::draft2019_09();
    settings.meta_schema = Some("https://json-schema.org/draft/2020-12/schema".into());
    settings.definitions_path = "#/$defs/".into();
    let mut value =
        serde_json::to_value(settings.into_generator().into_root_schema_for::<T>()).unwrap();
    if let Some(definitions) = value.as_object_mut().unwrap().remove("definitions") {
        value["$defs"] = definitions;
    }
    value
}

fn schema_ref(name: &str) -> Value {
    json!({"$ref":format!("./schemas/{name}.json")})
}

fn output(name: &str) -> Value {
    json!({"application/json":{"schema":schema_ref(name)}})
}

fn query(name: &str, required: bool, schema: Value) -> Value {
    json!({"name":name, "in":"query", "required":required, "schema":schema})
}

fn openapi() -> Value {
    let mut paths = serde_json::Map::new();
    for route in Route::ALL {
        let (content, parameters) = match route {
            Route::Health => (output("Health"), vec![]),
            Route::Capabilities => (output("Capabilities"), vec![]),
            Route::Snapshot => (
                output("Snapshot"),
                vec![query("page", false, json!({"type":"string"})), limit()],
            ),
            Route::Changes => (
                output("Changes"),
                vec![query("after", true, json!({"type":"string"})), limit()],
            ),
            Route::Events => (
                json!({"text/event-stream":{"schema":{"type":"string"}}}),
                vec![
                    json!({"name":"Last-Event-ID","in":"header","required":true,"schema":{"type":"string"}}),
                ],
            ),
            Route::Reports => (
                output("Report"),
                vec![
                    json!({"name":"kind", "in":"path","required":true,"schema":schema_ref("ReportKind")}),
                    json!({"name":"id", "in":"path","required":true,"schema":{"type":"string","maxLength":160}}),
                ],
            ),
        };
        let mut responses = serde_json::Map::new();
        responses.insert(
            "200".into(),
            json!({"description":"Successful response", "content":content}),
        );
        for (status, description) in [
            ("400", "Invalid request"),
            ("401", "Authentication failed"),
            ("403", "Access denied"),
            ("404", "Unknown route or report"),
            ("405", "Method unavailable"),
            ("409", "Obtain a new snapshot"),
            ("413", "Response exceeds its budget"),
            ("429", "Service at capacity"),
            ("503", "Temporarily unavailable"),
        ] {
            let content = if status == "503" && matches!(route, Route::Health) {
                json!({"application/json":{"schema":{"oneOf":[schema_ref("Health"),schema_ref("ErrorBody")]}}})
            } else {
                output("ErrorBody")
            };
            responses.insert(
                status.into(),
                json!({"description":description, "content":content}),
            );
        }
        paths.insert(
            format!("{BASE}{}", route.path()),
            json!({"get":{
                "operationId":route.name(), "parameters":parameters, "responses":responses,
                "summary":format!("Read {}", route.name()),
            }}),
        );
    }
    json!({
        "openapi":"3.1.0",
        "info":{"title":"Guanyan Desk External Data Service","version":CONTRACT},
        "servers":[{"url":"http://127.0.0.1:17680","description":"Default configured loopback address"}],
        "paths":paths,
        "components":{"securitySchemes":{"bearerAuth":{"type":"http","scheme":"bearer"}}},
        "security":[{"bearerAuth":[]}],
        "externalDocs":{"url":"guide.md","description":"Integration guide"}
    })
}

fn limit() -> Value {
    query(
        "limit",
        false,
        json!({"type":"integer","minimum":1,"maximum":250,"default":100}),
    )
}

fn asyncapi() -> Value {
    let message = |name: &str, ty: &str| {
        json!({"name":name,"contentType":"application/json","payload":{
            "schemaFormat":"application/schema+json;version=draft-2020-12","schema":schema_ref(ty)
        }})
    };
    json!({
        "asyncapi":"3.0.0",
        "info":{"title":"Guanyan Desk External Data Service events","version":CONTRACT},
        "servers":{"local":{"host":"127.0.0.1:17680","protocol":"http","security":[{"$ref":"#/components/securitySchemes/bearerAuth"}]}},
        "channels":{"events":{
            "address":format!("{BASE}{}", Route::Events.path()),
            "description":"SSE GET with Authorization and Last-Event-ID described by openapi.json. Comment frames are heartbeats.",
            "servers":[{"$ref":"#/servers/local"}],
            "messages":{"change":message("change","Delta"), "reset":message("reset","StreamReset")}
        }},
        "operations":{"receiveEvents":{
            "action":"receive", "channel":{"$ref":"#/channels/events"},
            "messages":[{"$ref":"#/channels/events/messages/change"},{"$ref":"#/channels/events/messages/reset"}]
        }},
        "components":{"securitySchemes":{"bearerAuth":{"type":"http","scheme":"bearer"}}}
    })
}

fn manifest() -> Value {
    json!({
        "manifestVersion":1,
        "productId":"guanyan-desk",
        "productName":"Guanyan Desk",
        "serviceId":SERVICE_ID,
        "protocolVersion":1,
        "contractVersion":CONTRACT,
        "basePath":BASE,
        "transport":[{"type":"rest","protocol":"http"},{"type":"sse","protocol":"http"}],
        "authentication":{"type":"bearer","header":"Authorization"},
        "readOnly":true,
        "documents":{
            "readme":"README.md","agent":"AGENTS.md","llms":"llms.txt","llmsFull":"llms-full.txt",
            "guide":"guide.md","openapi":"openapi.json","asyncapi":"asyncapi.json","schemas":"schemas",
            "examples":"examples","fixtures":"fixtures","contractTests":"contract-tests.md","changelog":"CHANGELOG.md"
        }
    })
}

fn generated() -> BTreeMap<String, Vec<u8>> {
    let mut files = BTreeMap::new();
    let mut insert = |name: &str, value: Value| {
        let mut bytes = serde_json::to_vec_pretty(&value).unwrap();
        bytes.push(b'\n');
        files.insert(name.to_string(), bytes);
    };
    insert("manifest.json", manifest());
    insert("openapi.json", openapi());
    insert("asyncapi.json", asyncapi());
    for (name, value) in [
        ("Health", schema::<Health>()),
        ("Capabilities", schema::<Capabilities>()),
        ("Snapshot", schema::<Snapshot>()),
        ("Changes", schema::<Changes>()),
        ("Report", schema::<Report>()),
        ("ReportKind", schema::<ReportKind>()),
        ("Delta", schema::<Delta>()),
        ("ErrorBody", schema::<ErrorBody>()),
        ("StreamReset", schema::<StreamReset>()),
    ] {
        insert(&format!("schemas/{name}.json"), value);
    }
    let time = "2000-01-01T00:00:00Z".to_string();
    let mut record = Record {
        key: "lanes/demo".into(),
        record: Row::Lanes(Lane {
            id: "demo".into(),
            name: "Synthetic lane".into(),
            sort_order: 0,
            updated_at: time.clone(),
        }),
    };
    insert(
        "fixtures/snapshot.json",
        json!(Snapshot {
            cursor: "synthetic-snapshot-cursor".into(),
            generated_at: time,
            next_page: None,
            records: vec![Arc::new(record.clone())],
        }),
    );
    if let Row::Lanes(lane) = &mut record.record {
        lane.name = "Updated synthetic lane".into();
    }
    let cursor = "synthetic-change-cursor".to_string();
    insert(
        "fixtures/changes.json",
        json!(Changes {
            cursor: cursor.clone(),
            has_more: false,
            events: vec![Delta {
                cursor,
                change: Change::Upsert {
                    record: Arc::new(record)
                }
            }],
        }),
    );
    insert(
        "fixtures/health.json",
        json!(Health {
            alive: true,
            ready: true,
            projection_current: true
        }),
    );
    insert(
        "fixtures/capabilities.json",
        json!(Capabilities {
            service_id: SERVICE_ID,
            protocol_version: 1,
            contract_version: CONTRACT,
            scopes: SCOPES.to_vec(),
            transports: ["rest", "sse"],
            replay_seconds: super::sync::TTL.as_secs(),
        }),
    );
    files
}

fn write_zip(path: &Path) -> Result<(), &'static str> {
    let is_zip = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("zip"));
    if !path.is_absolute() || !is_zip {
        return Err("invalid_export_path");
    }
    let stem = path.parent().ok_or("invalid_export_path")?;
    let temp = stem.join(format!(".guanyan-{}.zip", uuid::Uuid::new_v4()));
    let result = write_archive(&temp)
        .and_then(|()| std::fs::rename(&temp, path).map_err(|_| "export_failed"));
    if result.is_err() {
        let _ = std::fs::remove_file(temp);
    }
    result
}

fn write_archive(path: &Path) -> Result<(), &'static str> {
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|_| "export_failed")?;
    let mut zip = zip::ZipWriter::new(file);
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let generated = generated();
    for (name, bytes) in DOCUMENTS.iter().copied().chain(
        generated
            .iter()
            .map(|(name, bytes)| (name.as_str(), bytes.as_slice())),
    ) {
        zip.start_file(name, options).map_err(|_| "export_failed")?;
        zip.write_all(bytes).map_err(|_| "export_failed")?;
    }
    zip.finish()
        .and_then(|file| file.sync_all().map_err(Into::into))
        .map_err(|_| "export_failed")?;
    Ok(())
}

#[tauri::command]
pub fn external_data_guide(window: WebviewWindow) -> Result<&'static str, &'static str> {
    super::main_window(&window)?;
    Ok(GUIDE)
}

#[tauri::command]
pub async fn external_data_export(
    window: WebviewWindow,
    path: PathBuf,
) -> Result<(), &'static str> {
    super::main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || write_zip(&path))
        .await
        .map_err(|_| "export_failed")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_contracts() {
        let root =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs/reference/external-data-kit");
        for (name, bytes) in generated() {
            let file = root.join(&name);
            if std::env::var_os("GUANYAN_WRITE_CONTRACTS").is_some() {
                std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                std::fs::write(&file, &bytes).unwrap();
            }
            assert_eq!(
                std::fs::read(&file).unwrap_or_default(),
                bytes,
                "contract drift in {name}"
            );
        }
    }

    #[test]
    fn zip_contains_only_documentation_and_synthetic_fixtures() {
        let path = std::env::temp_dir().join(format!("guanyan-kit-{}.zip", uuid::Uuid::new_v4()));
        write_zip(&path).unwrap();
        let file = std::fs::File::open(&path).unwrap();
        let zip = zip::ZipArchive::new(file).unwrap();
        let generated = generated();
        let expected: std::collections::BTreeSet<_> = DOCUMENTS
            .iter()
            .map(|(name, _)| *name)
            .chain(generated.keys().map(String::as_str))
            .collect();
        let found: std::collections::BTreeSet<_> = zip.file_names().collect();
        assert_eq!(found, expected);
        assert!(!found
            .iter()
            .any(|name| name.contains("token") || name.ends_with(".sqlite3")));
        let _ = std::fs::remove_file(path);
    }
}
