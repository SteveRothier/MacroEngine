import fs from "fs";

const schemaPath = "src-tauri/crates/engine/src/schema.rs";
let src = fs.readFileSync(schemaPath, "utf8");

const raw = fs.readFileSync("scripts/_variants.txt", "utf8").replace(/^\uFEFF/, "");
const parts = raw.split(/---NAMES---/);
if (parts.length < 2) throw new Error("missing ---NAMES--- in _variants.txt");
const variants = parts[0].trimEnd();
const names = parts[1]
  .trim()
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);

if (src.includes("WaitUntil {")) {
  console.log("schema already patched");
  process.exit(0);
}

// Enrich existing MouseMove / MouseClick / ScreenImage
src = src.replace(
  `    #[serde(rename = "mouse.move")]
    MouseMove {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
    },`,
  `    #[serde(rename = "mouse.move")]
    MouseMove {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
        #[serde(default)]
        relative: bool,
    },`,
);

src = src.replace(
  `        #[serde(default = "default_button")]
        button: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
    },
    #[serde(rename = "mouse.move")]`,
  `        #[serde(default = "default_button")]
        button: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
        #[serde(default = "default_click_count")]
        count: u32,
    },
    #[serde(rename = "mouse.move")]`,
);

src = src.replace(
  `        #[serde(default = "default_image_threshold")]
        threshold: u8,
        #[serde(default, rename = "timeoutMs")]
        timeout_ms: u64,
    },
    /// Type a multi-character string`,
  `        #[serde(default = "default_image_threshold")]
        threshold: u8,
        #[serde(default, rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default)]
        x2: Option<i32>,
        #[serde(default)]
        y2: Option<i32>,
        #[serde(default, rename = "destX")]
        dest_x: Option<String>,
        #[serde(default, rename = "destY")]
        dest_y: Option<String>,
        #[serde(default, rename = "moveCursor")]
        move_cursor: bool,
    },
    /// Type a multi-character string`,
);

const insertAt = src.indexOf("    /// Visual comment / separator");
if (insertAt < 0) throw new Error("MetaComment marker not found");
src = src.slice(0, insertAt) + variants + "\n\n" + src.slice(insertAt);

const arm = names.map((n) => `            | Self::${n} { enabled, .. }`).join("\n");
const armR = names.map((n) => `            | Self::${n} { repeat, .. }`).join("\n");

src = src.replace(
  `            | Self::TextType { enabled, .. }
            | Self::MetaComment { enabled, .. } => enabled,`,
  `            | Self::TextType { enabled, .. }
${arm}
            | Self::MetaComment { enabled, .. } => enabled,`,
);

src = src.replace(
  `            | Self::TextType { repeat, .. }
            | Self::MetaComment { repeat, .. } => repeat,`,
  `            | Self::TextType { repeat, .. }
${armR}
            | Self::MetaComment { repeat, .. } => repeat,`,
);

const defaults = `
fn default_wait_timeout() -> u64 { 30_000 }
fn default_wait_poll() -> u64 { 100 }
fn default_on_timeout() -> String { "fail".into() }
fn default_true() -> bool { true }
fn default_out_prefix() -> String { "win_".into() }
fn default_pixel_tol() -> u8 { 16 }
fn default_one() -> f64 { 1.0 }
fn default_date_fmt() -> String { "%Y-%m-%d".into() }
fn default_click_count() -> u32 { 1 }
`;

if (!src.includes("fn default_wait_timeout")) {
  src = src.replace(
    "fn default_image_threshold() -> u8 {\n    85\n}",
    "fn default_image_threshold() -> u8 {\n    85\n}\n" + defaults,
  );
}

fs.writeFileSync(schemaPath, src);
console.log("patched schema with", names.length, "variants");
