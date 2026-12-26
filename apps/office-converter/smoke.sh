#!/usr/bin/env bash
set -euo pipefail
temp=$(mktemp -d)
cleanup() {
  if [[ -n "${converter:-}" ]]; then kill "$converter" 2>/dev/null || true; fi
  rm -rf "$temp"
}
trap cleanup EXIT
printf '<html><body><p>Legacy Writer sample</p></body></html>' > "$temp/writer.html"
printf 'Legacy Calc sample,42\n' > "$temp/calc.csv"
cat > "$temp/slides.fodp" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:mimetype="application/vnd.oasis.opendocument.presentation" office:version="1.2">
<office:body><office:presentation><draw:page draw:name="Slide"><draw:frame svg:x="1cm" svg:y="1cm" svg:width="10cm" svg:height="3cm"><draw:text-box><text:p>Legacy Slides sample</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body>
</office:document>
XML
generate() {
  libreoffice "-env:UserInstallation=file://$temp/profile" --headless --convert-to "$1" --outdir "$temp" "$temp/$2"
}
generate 'doc:MS Word 97' writer.html
generate 'xls:MS Excel 97' calc.csv
generate 'ppt:MS PowerPoint 97' slides.fodp
PORT=19873 node apps/office-converter/server.mjs &
converter=$!
curl --retry 10 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:19873/health
convert() {
  curl -fsS -H 'Content-Type: application/octet-stream' --data-binary "@$temp/$1.$2" "http://127.0.0.1:19873/convert/$2" -o "$temp/$1.$3"
  unzip -tq "$temp/$1.$3"
  unzip -p "$temp/$1.$3" "$4" | grep -q "$5"
}
convert writer doc docx word/document.xml 'Legacy Writer sample'
convert calc xls xlsx xl/sharedStrings.xml 'Legacy Calc sample'
convert slides ppt pptx ppt/slides/slide1.xml 'Legacy Slides sample'
