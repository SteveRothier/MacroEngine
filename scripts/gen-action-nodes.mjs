/** One-shot generator: writes ActionNode variant snippets + match arm names. */
import fs from "fs";
const meta = `
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,`;

const variants = [
  ["wait.until", "WaitUntil", `condition: Condition,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default = "default_wait_poll", rename = "pollMs")]
        poll_ms: u64,
        #[serde(default = "default_on_timeout", rename = "onTimeout")]
        on_timeout: String,`],
  ["control.break", "ControlBreak", ``],
  ["control.continue", "ControlContinue", ``],
  ["control.label", "ControlLabel", `name: String,`],
  ["control.goto", "ControlGoto", `label: String,`],
  ["var.math", "VarMath", `name: String,
        op: String,
        value: MacroValue,`],
  ["dialog.message", "DialogMessage", `#[serde(default)]
        title: String,
        text: String,`],
  ["dialog.confirm", "DialogConfirm", `#[serde(default)]
        title: String,
        text: String,
        #[serde(default, rename = "destVar")]
        dest_var: Option<String>,`],
  ["dialog.prompt", "DialogPrompt", `#[serde(default)]
        title: String,
        text: String,
        #[serde(rename = "destVar")]
        dest_var: String,
        #[serde(default)]
        default: String,`],
  ["window.close", "WindowClose", `title: String,`],
  ["window.state", "WindowState", `title: String,
        state: String,`],
  ["window.visibility", "WindowVisibility", `title: String,
        #[serde(default = "default_true")]
        visible: bool,`],
  ["window.move", "WindowMove", `title: String,
        x: i32,
        y: i32,`],
  ["window.resize", "WindowResize", `title: String,
        #[serde(rename = "w")]
        width: i32,
        #[serde(rename = "h")]
        height: i32,`],
  ["window.get", "WindowGet", `title: String,
        #[serde(default = "default_out_prefix", rename = "outPrefix")]
        out_prefix: String,`],
  ["file.move", "FileMove", `from: String,
        to: String,`],
  ["file.delete", "FileDelete", `path: String,`],
  ["file.rename", "FileRename", `from: String,
        to: String,`],
  ["file.read", "FileRead", `path: String,
        #[serde(rename = "destVar")]
        dest_var: String,`],
  ["file.write", "FileWrite", `path: String,
        text: String,`],
  ["file.append", "FileAppend", `path: String,
        text: String,`],
  ["folder.create", "FolderCreate", `path: String,`],
  ["folder.delete", "FolderDelete", `path: String,`],
  ["folder.zip", "FolderZip", `from: String,
        to: String,`],
  ["folder.unzip", "FolderUnzip", `from: String,
        to: String,`],
  ["screen.pixel", "ScreenPixel", `x: i32,
        y: i32,
        #[serde(rename = "destVar")]
        dest_var: String,`],
  ["screen.findPixel", "ScreenFindPixel", `color: String,
        #[serde(default = "default_pixel_tol")]
        tolerance: u8,
        #[serde(default)]
        x1: Option<i32>,
        #[serde(default)]
        y1: Option<i32>,
        #[serde(default)]
        x2: Option<i32>,
        #[serde(default)]
        y2: Option<i32>,
        #[serde(default, rename = "destX")]
        dest_x: Option<String>,
        #[serde(default, rename = "destY")]
        dest_y: Option<String>,
        #[serde(default, rename = "moveCursor")]
        move_cursor: bool,`],
  ["screen.capture", "ScreenCapture", `path: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
        #[serde(default)]
        w: Option<i32>,
        #[serde(default)]
        h: Option<i32>,`],
  ["mouse.drag", "MouseDrag", `#[serde(default = "default_button")]
        button: String,
        x1: i32,
        y1: i32,
        x2: i32,
        y2: i32,`],
  ["app.launch", "AppLaunch", `path: String,
        #[serde(default)]
        args: Vec<String>,`],
  ["app.url", "AppUrl", `url: String,`],
  ["app.beep", "AppBeep", ``],
  ["system.shutdown", "SystemShutdown", ``],
  ["system.sleep", "SystemSleep", ``],
  ["clipboard.clear", "ClipboardClear", ``],
  ["clipboard.math", "ClipboardMath", `#[serde(default = "default_one")]
        delta: f64,`],
  ["wait.window", "WaitWindow", `title: String,
        #[serde(default = "default_true")]
        appear: bool,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,`],
  ["wait.process", "WaitProcess", `exe: String,
        #[serde(default = "default_true")]
        appear: bool,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,`],
  ["wait.pixel", "WaitPixel", `x: i32,
        y: i32,
        color: String,
        #[serde(default = "default_pixel_tol")]
        tolerance: u8,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,`],
  ["wait.user", "WaitUser", `#[serde(default)]
        key: Option<String>,
        #[serde(default)]
        mods: KeyMods,
        #[serde(default, rename = "mouseMove")]
        mouse_move: bool,
        #[serde(default, rename = "timeoutMs")]
        timeout_ms: Option<u64>,`],
  ["text.replace", "TextReplace", `#[serde(rename = "sourceVar")]
        source_var: String,
        pattern: String,
        replacement: String,
        #[serde(rename = "destVar")]
        dest_var: String,`],
  ["text.transform", "TextTransform", `#[serde(rename = "sourceVar")]
        source_var: String,
        op: String,
        #[serde(rename = "destVar")]
        dest_var: String,
        #[serde(default)]
        arg: String,`],
  ["text.typeDate", "TextTypeDate", `#[serde(default = "default_date_fmt")]
        format: String,`],
  ["text.typeEnv", "TextTypeEnv", `name: String,`],
  ["var.datetime", "VarDatetime", `#[serde(rename = "destVar")]
        dest_var: String,
        #[serde(default = "default_date_fmt")]
        format: String,`],
  ["uia.click", "UiaClick", `#[serde(rename = "windowTitle")]
        window_title: String,
        #[serde(default, rename = "automationId")]
        automation_id: Option<String>,
        #[serde(default)]
        name: Option<String>,`],
  ["uia.setValue", "UiaSetValue", `#[serde(rename = "windowTitle")]
        window_title: String,
        #[serde(default, rename = "automationId")]
        automation_id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        value: String,`],
];

let out = "";
for (const [rename, name, fields] of variants) {
  out += `    #[serde(rename = "${rename}")]\n`;
  out += `    ${name} {${meta}`;
  if (fields.trim()) {
    const indented = fields
      .split("\n")
      .map((l) => (l.trim() ? (l.startsWith(" ") ? l : "        " + l) : l))
      .join("\n");
    out += `\n${indented}`;
  }
  out += `\n    },\n`;
}
const body = out + "\n---NAMES---\n" + variants.map(([, n]) => n).join("\n") + "\n";
fs.writeFileSync("scripts/_variants.txt", body, "utf8");
console.log("wrote scripts/_variants.txt", variants.length);
