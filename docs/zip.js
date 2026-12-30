/* Zero-dependency pure-ES ZIP archive builder (Store method + CRC-32 + UTF-8 flag).
 * Works in all modern browsers (including file://) and Node.js.
 */
(function (root) {
  "use strict";

  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dosDateTime(date) {
    const d = date || new Date();
    const year = Math.max(1980, d.getFullYear());
    const dosTime =
      ((d.getHours() & 0x1f) << 11) |
      ((d.getMinutes() & 0x3f) << 5) |
      ((Math.floor(d.getSeconds() / 2)) & 0x1f);
    const dosDate =
      (((year - 1980) & 0x7f) << 9) |
      (((d.getMonth() + 1) & 0x0f) << 5) |
      (d.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  function toUtf8Bytes(input) {
    if (input instanceof Uint8Array) return input;
    return new TextEncoder().encode(String(input));
  }

  /**
   * Build a standard ZIP file Uint8Array from an array of { name, data }.
   * Filenames are normalized with forward slashes and marked with UTF-8 flag (0x0800).
   */
  function createZip(files, date) {
    const { dosTime, dosDate } = dosDateTime(date);
    const entries = [];
    let localOffset = 0;

    for (const file of files) {
      const cleanName = String(file.name).replace(/\\/g, "/").replace(/^\/+/, "");
      const nameBytes = toUtf8Bytes(cleanName);
      const dataBytes = toUtf8Bytes(file.data);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local file header (30 bytes + name)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // Local file header signature
      lv.setUint16(4, 20, true);         // Version needed to extract (2.0)
      lv.setUint16(6, 0x0800, true);     // General purpose bit flag: UTF-8
      lv.setUint16(8, 0, true);          // Compression method: Store (0)
      lv.setUint16(10, dosTime, true);   // File last mod time
      lv.setUint16(12, dosDate, true);   // File last mod date
      lv.setUint32(14, crc, true);       // CRC-32
      lv.setUint32(18, size, true);      // Compressed size
      lv.setUint32(22, size, true);      // Uncompressed size
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);         // Extra field length
      localHeader.set(nameBytes, 30);

      entries.push({
        nameBytes,
        dataBytes,
        crc,
        size,
        localHeader,
        offset: localOffset,
      });

      localOffset += localHeader.length + size;
    }

    const centralChunks = [];
    let centralSize = 0;
    for (const e of entries) {
      const ch = new Uint8Array(46 + e.nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); // Central file header signature
      cv.setUint16(4, 20, true);         // Version made by
      cv.setUint16(6, 20, true);         // Version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // Store
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, e.crc, true);
      cv.setUint32(20, e.size, true);
      cv.setUint32(24, e.size, true);
      cv.setUint16(28, e.nameBytes.length, true);
      cv.setUint16(30, 0, true);         // Extra length
      cv.setUint16(32, 0, true);         // Comment length
      cv.setUint16(34, 0, true);         // Disk number start
      cv.setUint16(36, 0, true);         // Internal file attrs
      cv.setUint32(38, 0, true);         // External file attrs
      cv.setUint32(42, e.offset, true);  // Relative offset of local header
      ch.set(e.nameBytes, 46);
      centralChunks.push(ch);
      centralSize += ch.length;
    }

    // End of central directory record (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, localOffset, true);
    ev.setUint16(20, 0, true);

    const out = new Uint8Array(localOffset + centralSize + eocd.length);
    let pos = 0;
    for (const e of entries) {
      out.set(e.localHeader, pos);
      pos += e.localHeader.length;
      out.set(e.dataBytes, pos);
      pos += e.dataBytes.length;
    }
    for (const ch of centralChunks) {
      out.set(ch, pos);
      pos += ch.length;
    }
    out.set(eocd, pos);
    return out;
  }

  function downloadBlob(bytes, filename, mime) {
    const blob = new Blob([bytes], { type: mime || "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  const api = { createZip, crc32, downloadBlob };
  root.RimeZip = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
