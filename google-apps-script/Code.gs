/**
 * ============================================================
 *  WAFFLEMAN LEGIAN — Google Apps Script (Order & Booking Logger)
 * ============================================================
 *
 *  CARA DEPLOY (singkat):
 *  1. Buat Google Spreadsheet baru → menu Extensions › Apps Script.
 *  2. Hapus isi default, paste seluruh file ini, lalu Save (💾).
 *  3. Pilih fungsi `setup` di toolbar → klik Run → izinkan akses (Authorize).
 *     Ini akan membuat tab `Waffle_Orders` & `Tour_Bookings` otomatis.
 *  4. Klik Deploy › New deployment › ikon ⚙️ › pilih "Web app".
 *       - Description     : Waffleman API
 *       - Execute as      : Me
 *       - Who has access  : Anyone
 *  5. Klik Deploy → salin "Web app URL" (berakhiran /exec).
 *  6. Tempel URL tersebut ke `GOOGLE_SCRIPT_URL` di js/order-handler.js.
 *
 *  ⚠️ Setiap kali kode ini diubah: Deploy › Manage deployments › ✏️ Edit
 *     › Version: "New version" › Deploy (URL tetap sama).
 *
 *  Test cepat: buka URL /exec di browser → harus tampil JSON status "ok".
 * ============================================================
 */

/** Kosongkan jika script dibuat dari dalam Spreadsheet (container-bound).
 *  Isi dengan ID spreadsheet jika script dibuat terpisah (standalone). */
const SPREADSHEET_ID = "";

const TIMEZONE = "Asia/Makassar"; // WITA — Bali

const SHEET_CONFIG = {
  order: {
    name: "Waffle_Orders",
    prefix: "WM",
    defaultStatus: "Pending",
    statuses: ["Pending", "Confirmed", "Preparing", "Ready", "Delivered", "Completed", "Cancelled"],
    headers: [
      "Order_ID", "Timestamp", "Customer_Name", "Order_Type", "Table_or_Hotel",
      "Items_Detail", "Total_Amount", "Notes", "Channel", "Status",
    ],
    color: "#C8862A",
  },
  tour: {
    name: "Tour_Bookings",
    prefix: "TR",
    defaultStatus: "New Inquiry",
    statuses: ["New Inquiry", "Confirmed", "Paid", "Completed", "Cancelled"],
    headers: [
      "Booking_ID", "Timestamp", "Customer_Name", "Tour_Package", "Tour_Date",
      "Adults", "Children", "Hotel_Pickup", "Special_Request", "Channel", "Status",
    ],
    color: "#1F8A5B",
  },
};

const ID_START = 1000; // first ID will be WM-1001 / TR-1001

/* ------------------------------------------------------------ */

function doGet() {
  return jsonResponse({ status: "ok", message: "Waffleman API is running 🧇" });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);

    const data = parseBody(e);
    const type = data.type === "tour" ? "tour" : data.type === "order" ? "order" : null;
    if (!type) throw new Error("Invalid or missing 'type' (expected 'order' or 'tour').");

    // De-duplicate retries (the website may send a no-cors fallback copy)
    const cache = CacheService.getScriptCache();
    const ref = String(data.clientRef || "").slice(0, 60);
    if (ref) {
      const existing = cache.get("ref_" + ref);
      if (existing) return jsonResponse({ status: "success", orderId: existing, duplicate: true });
    }

    const ss = getSpreadsheet();
    const sheets = ensureSheets(ss);
    const cfg = SHEET_CONFIG[type];
    const sheet = sheets[type];
    const id = nextId(sheet, cfg.prefix, type);
    const ts = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm:ss");

    let row;
    if (type === "order") {
      row = [
        id,
        ts,
        clean(data.customerName),
        oneOf(data.orderType, ["Dine-in", "Takeaway", "Hotel Delivery"], "Dine-in"),
        clean(data.tableOrHotel),
        clean(data.itemsDetail, 2000),
        Number(data.totalAmount) || 0,
        clean(data.notes, 1000),
        oneOf(data.channel, ["WhatsApp", "Email"], "WhatsApp"),
        cfg.defaultStatus,
      ];
    } else {
      row = [
        id,
        ts,
        clean(data.customerName),
        clean(data.tourPackage),
        clean(data.tourDate),
        Math.max(0, parseInt(data.adults, 10) || 0),
        Math.max(0, parseInt(data.children, 10) || 0),
        clean(data.hotelPickup),
        clean(data.specialRequest, 1000),
        oneOf(data.channel, ["WhatsApp", "Email"], "WhatsApp"),
        cfg.defaultStatus,
      ];
    }

    sheet.appendRow(row);
    if (ref) cache.put("ref_" + ref, id, 21600); // remember for 6 hours

    return jsonResponse({ status: "success", orderId: id });
  } catch (err) {
    return jsonResponse({ status: "error", message: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/** Run once manually from the editor to authorize & create the sheets. */
function setup() {
  ensureSheets(getSpreadsheet());
  Logger.log("✅ Sheets ready: Waffle_Orders & Tour_Bookings");
}

/* ------------------------- Helpers -------------------------- */

function getSpreadsheet() {
  return SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function ensureSheets(ss) {
  const out = {};
  Object.keys(SHEET_CONFIG).forEach(function (key) {
    const cfg = SHEET_CONFIG[key];
    let sheet = ss.getSheetByName(cfg.name);
    if (!sheet) {
      sheet = ss.insertSheet(cfg.name);
      formatSheet(sheet, cfg);
    } else if (sheet.getLastRow() === 0) {
      formatSheet(sheet, cfg);
    }
    out[key] = sheet;
  });
  return out;
}

function formatSheet(sheet, cfg) {
  const cols = cfg.headers.length;
  sheet.getRange(1, 1, 1, cols)
    .setValues([cfg.headers])
    .setFontWeight("bold")
    .setFontColor("#FFFFFF")
    .setBackground(cfg.color)
    .setHorizontalAlignment("center");
  sheet.setFrozenRows(1);
  sheet.setColumnWidths(1, cols, 150);

  // Status dropdown on the whole Status column
  const statusCol = cfg.headers.indexOf("Status") + 1;
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(cfg.statuses, true).setAllowInvalid(true).build();
  sheet.getRange(2, statusCol, sheet.getMaxRows() - 1, 1).setDataValidation(rule);

  // Money format for order totals
  const totalCol = cfg.headers.indexOf("Total_Amount") + 1;
  if (totalCol > 0) sheet.getRange(2, totalCol, sheet.getMaxRows() - 1, 1).setNumberFormat('"Rp" #,##0');

  // Wrap long text columns
  ["Items_Detail", "Notes", "Special_Request"].forEach(function (h) {
    const c = cfg.headers.indexOf(h) + 1;
    if (c > 0) sheet.setColumnWidth(c, 320).getRange(2, c, sheet.getMaxRows() - 1, 1).setWrap(true);
  });
}

/** Unique incremental ID: max(existing IDs in sheet, stored counter) + 1 */
function nextId(sheet, prefix, type) {
  const props = PropertiesService.getScriptProperties();
  const key = "counter_" + type;
  let max = Number(props.getProperty(key)) || ID_START;

  const last = sheet.getLastRow();
  if (last > 1) {
    const re = new RegExp("^" + prefix + "-(\\d+)$");
    sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) {
      const m = String(r[0]).match(re);
      if (m) max = Math.max(max, Number(m[1]));
    });
  }
  const next = max + 1;
  props.setProperty(key, String(next));
  return prefix + "-" + next;
}

function parseBody(e) {
  if (e && e.postData && e.postData.contents) {
    try { return JSON.parse(e.postData.contents); } catch (_) { /* fall through */ }
  }
  return (e && e.parameter) || {};
}

/** Trim, limit length & neutralise spreadsheet formula injection. */
function clean(value, max) {
  let s = String(value == null ? "" : value).trim().slice(0, max || 500);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function oneOf(value, allowed, fallback) {
  return allowed.indexOf(value) !== -1 ? value : fallback;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
