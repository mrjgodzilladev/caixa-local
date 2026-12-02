export function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[\p{White_Space}\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(
    text,
  )
    ? "'" + text
    : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}
