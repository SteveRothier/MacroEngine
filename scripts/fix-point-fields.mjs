import fs from "fs";
const path = "src/macros/CatalogActionProps.tsx";
let s = fs.readFileSync(path, "utf8");
const needle = `<div className="caster-field" style={{ gridColumn: "1 / -1" }}>
          <PointFields`;
const repl = `<Field label={t("macros.params.position")} full>
          <PointFields`;
let count = 0;
while (s.includes(needle)) {
  s = s.replace(needle, repl);
  count++;
}
// close matching div after PointFields blocks that we opened as Field
// Only replace the first </div> that follows each PointFields onChange closing for these cases —
// safer: replace pattern of PointFields ... />\n        </div> when preceded by Field label position
s = s.replace(
  /(label=\{t\("macros\.params\.position"\)\} full>\s*<PointFields[\s\S]*?\/>)\s*<\/div>/g,
  "$1\n        </Field>",
);
fs.writeFileSync(path, s);
console.log("fixed", count);
