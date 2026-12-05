import fs from "fs";

const files = [
  "src-tauri/crates/engine/src/convert.rs",
  "src-tauri/crates/engine/src/record.rs",
  "src-tauri/crates/engine/src/app_state.rs",
  "src-tauri/crates/engine/src/macro_vm.rs",
  "src-tauri/crates/engine/src/schema.rs",
];

for (const p of files) {
  let s = fs.readFileSync(p, "utf8");
  // Match patterns wrongly appended after ..
  s = s.replace(/\{\s*\.\.\s*,\s*count: 1\}/g, "{ .. }");
  s = s.replace(/\{\s*\.\.\s*,\s*relative: false\}/g, "{ .. }");
  s = s.replace(
    /\{\s*\.\.\s*,\s*x2: None, y2: None, dest_x: None, dest_y: None, move_cursor: false\}/g,
    "{ .. }",
  );
  s = s.replace(
    /\{ ([^}]*?)\.\.\s*,\s*count: 1\}/g,
    (_m, pre) => `{ ${pre}.. }`,
  );
  s = s.replace(
    /\{ ([^}]*?)\.\.\s*,\s*relative: false\}/g,
    (_m, pre) => `{ ${pre}.. }`,
  );
  s = s.replace(
    /\{ ([^}]*?)\.\.\s*,\s*x2: None, y2: None, dest_x: None, dest_y: None, move_cursor: false\}/g,
    (_m, pre) => `{ ${pre}.. }`,
  );
  // Multiline: `.. , count: 1,` inside match
  s = s.replace(/\.\.\s*,\s*count: 1,/g, "..");
  s = s.replace(/\.\.\s*,\s*relative: false,/g, "..");
  s = s.replace(
    /\.\.\s*,\s*x2: None, y2: None, dest_x: None, dest_y: None, move_cursor: false,/g,
    "..",
  );
  // Leading comma before field at end of init
  s = s.replace(/,\s*\n(\s*), count: 1\s*\}/g, ",\n$1count: 1\n$1}");
  s = s.replace(/,\s*\n(\s*), relative: false\s*\}/g, ",\n$1relative: false\n$1}");
  s = s.replace(/\n(\s*), count: 1\s*\}/g, "\n$1count: 1\n$1}");
  s = s.replace(/\n(\s*), relative: false\s*\}/g, "\n$1relative: false\n$1}");
  s = s.replace(/, count: 1\}\)/g, ", count: 1 })");
  s = s.replace(/, relative: false\}\)/g, ", relative: false })");
  fs.writeFileSync(p, s);
  console.log("cleaned", p);
}
