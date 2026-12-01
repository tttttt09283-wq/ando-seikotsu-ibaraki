// ブラウザ用：node:crypto の createHash の代わり（体験版の内容ハッシュ用。セキュリティ用途ではない）
export function createHash() {
  let s = "";
  const api = { update(x: string | Uint8Array) { s += typeof x === "string" ? x : Array.from(x).join(","); return api; }, digest() {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
    return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).repeat(2);
  } };
  return api;
}
export default { createHash };
