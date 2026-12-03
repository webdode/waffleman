/* ============================================================
   WAFFLEMAN — Order & Booking Handler
   ------------------------------------------------------------
   ⚙️  CONFIGURATION — edit these values only
   ============================================================ */
const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxKgSd9NX2nT9yn88eh2hPuoRjqRw0y7X38ZYClJu3JpiFNURX5PDnkXXF6JWj-37bvXw/exec";

const WHATSAPP_NUMBER = "628993366815";          // international format, no "+" / spaces
const BUSINESS_EMAIL = "hello@waffleman-bali.com";
const REQUEST_TIMEOUT_MS = 6000;                  // max wait for Google Sheets before continuing anyway
const CART_STORAGE_KEY = "waffleman_cart_v1";

/* Tour packages (used by the booking modal & estimate) */
const TOUR_PACKAGES = {
  "kintamani-cycling": { name: "Kintamani Downhill Cycling", adult: 450000, child: 350000 },
  "ubud-bike": { name: "Ubud Countryside Bike Tour", adult: 400000, child: 300000 },
  "river-tubing": { name: "River Tubing Tukad Pakerisan Tampaksiring", adult: 350000, child: 275000 },
  "atv-rafting": { name: "ATV & White Water Rafting Combo", adult: 950000, child: 750000 },
  "private-car": { name: "Private Car Charter / Airport Transfer", adult: 0, child: 0, flat: 650000, flatLabel: "per car (10 hrs)" },
};

/* ============================================================
   Helpers
   ============================================================ */
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const formatIDR = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
  const refreshIcons = () => window.lucide && window.lucide.createIcons();
  const escapeHTML = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const makeClientRef = () => "WEB-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
  const fallbackId = (prefix) => prefix + "-W" + String(Date.now()).slice(-6);
  const isConfigured = () => GOOGLE_SCRIPT_URL && /^https:\/\/script\.google\.com\//.test(GOOGLE_SCRIPT_URL);

  /* ---------------- Toasts ---------------- */
  function toast(message, type = "info", ms = 3200) {
    let wrap = $(".toast-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "toast-wrap";
      wrap.setAttribute("role", "status");
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    const icon = { success: "check-circle-2", error: "alert-circle", info: "info" }[type] || "info";
    const el = document.createElement("div");
    el.className = "toast toast--" + type;
    el.innerHTML = `<i data-lucide="${icon}"></i><span>${escapeHTML(message)}</span>`;
    wrap.appendChild(el);
    refreshIcons();
    setTimeout(() => {
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 300);
    }, ms);
  }
  window.wmToast = toast;

  /* ============================================================
     Google Sheets submission (never blocks the customer)
     1) Try normal CORS POST → read JSON { status, orderId }
     2) If that fails → fire a `no-cors` POST (fire-and-forget)
        and continue with a local fallback ID.
     Body is sent as text/plain to avoid a CORS preflight.
     ============================================================ */
  async function sendToSheet(payload) {
    if (!isConfigured()) {
      console.info("[Waffleman] GOOGLE_SCRIPT_URL not configured — skipping sheet logging.");
      return { ok: false, reason: "not-configured" };
    }
    if (!navigator.onLine) return { ok: false, reason: "offline" };

    const body = JSON.stringify(payload);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(GOOGLE_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body,
        redirect: "follow",
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data = await res.json();
      if (data && data.status === "success" && data.orderId) return { ok: true, id: data.orderId };
      throw new Error((data && data.message) || "Unexpected response");
    } catch (err) {
      clearTimeout(timer);
      console.warn("[Waffleman] CORS request failed, using no-cors fallback:", err);
      try {
        // Server de-duplicates by clientRef, so this is safe even if the first request actually landed.
        fetch(GOOGLE_SCRIPT_URL, {
          method: "POST",
          mode: "no-cors",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body,
          keepalive: true,
        }).catch(() => {});
      } catch (_) { /* ignore */ }
      return { ok: false, reason: "fallback" };
    }
  }

  function setLoading(btn, loading, text) {
    if (!btn) return;
    if (loading) {
      btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${text || "Saving…"}`;
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
      refreshIcons();
    }
  }

  function openChannel(channel, { waText, subject, emailBody }) {
    const url =
      channel === "WhatsApp"
        ? `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(waText)}`
        : `mailto:${BUSINESS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`;
    // location.href (instead of window.open) avoids popup blockers after an async call
    window.location.href = url;
  }

  /* ============================================================
     Cart (localStorage)
     ============================================================ */
  const Cart = {
    read() {
      try { return JSON.parse(localStorage.getItem(CART_STORAGE_KEY)) || []; }
      catch (_) { return []; }
    },
    write(items) {
      try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items)); } catch (_) {}
      renderCart();
    },
    add(item) {
      const items = Cart.read();
      const found = items.find((i) => i.id === item.id);
      if (found) found.qty += 1;
      else items.push({ id: item.id, name: item.name, price: Number(item.price), qty: 1 });
      Cart.write(items);
    },
    change(id, delta) {
      const items = Cart.read()
        .map((i) => (i.id === id ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0);
      Cart.write(items);
    },
    clear() { Cart.write([]); },
    count: () => Cart.read().reduce((s, i) => s + i.qty, 0),
    total: () => Cart.read().reduce((s, i) => s + i.qty * i.price, 0),
  };
  window.WafflemanCart = Cart;

  /* ============================================================
     Inject cart drawer + tour modal (available on every page)
     ============================================================ */
  function injectUI() {
    if ($("#cart-drawer")) return;
    const tourOptions = Object.entries(TOUR_PACKAGES)
      .map(([key, t]) => `<option value="${key}">${escapeHTML(t.name)}</option>`)
      .join("");

    const html = `
    <div class="overlay" data-overlay></div>

    <aside class="drawer" id="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" aria-hidden="true">
      <header class="drawer__head">
        <h2 id="cart-title"><i data-lucide="shopping-bag"></i> Your Order</h2>
        <button class="icon-btn" type="button" data-close-ui aria-label="Close"><i data-lucide="x"></i></button>
      </header>
      <div class="drawer__body">
        <div id="cart-items"></div>

        <form id="checkout-form" class="form" novalidate>
          <h3><i data-lucide="clipboard-list"></i> Checkout Details</h3>
          <div class="field">
            <label for="co-name">Your Name <span class="req">*</span></label>
            <input id="co-name" name="customerName" autocomplete="name" placeholder="e.g. Sarah Johnson" required>
            <span class="field__error">Please enter your name.</span>
          </div>
          <fieldset class="field">
            <legend>Order Type <span class="req">*</span></legend>
            <div class="segmented">
              <input type="radio" id="ot-dine" name="orderType" value="Dine-in" checked>
              <label for="ot-dine"><i data-lucide="armchair"></i>Dine-in</label>
              <input type="radio" id="ot-take" name="orderType" value="Takeaway">
              <label for="ot-take"><i data-lucide="shopping-bag"></i>Takeaway</label>
              <input type="radio" id="ot-hotel" name="orderType" value="Hotel Delivery">
              <label for="ot-hotel"><i data-lucide="bike"></i>Hotel Delivery</label>
            </div>
          </fieldset>
          <div class="field" data-area-field hidden>
            <label for="co-area">Delivery Area <span class="req">*</span></label>
            <select id="co-area" name="area">
              <option value="Legian">Legian</option>
              <option value="Kuta">Kuta</option>
              <option value="Seminyak">Seminyak</option>
            </select>
          </div>
          <div class="field">
            <label for="co-place" data-place-label>Table Number <span class="req">*</span></label>
            <input id="co-place" name="tableOrHotel" placeholder="e.g. Table 5">
            <span class="field__error">This field is required.</span>
            <span class="field__hint" data-place-hint>You'll find the number on your table.</span>
          </div>
          <div class="field">
            <label for="co-notes">Notes</label>
            <textarea id="co-notes" name="notes" placeholder="Allergies, less sugar, room number, pickup time…"></textarea>
          </div>
        </form>
      </div>
      <footer class="drawer__foot">
        <div class="drawer__total"><span>Total</span><strong data-cart-total>Rp 0</strong></div>
        <div class="drawer__btns">
          <button type="button" class="btn btn--wa" data-checkout="WhatsApp"><i data-lucide="message-circle"></i> Order via WhatsApp</button>
          <button type="button" class="btn btn--outline" data-checkout="Email"><i data-lucide="mail"></i> Order via Email</button>
        </div>
        <p class="save-note"><i data-lucide="shield-check"></i> Your order is recorded &amp; confirmed by our team.</p>
      </footer>
    </aside>

    <div class="modal" id="tour-modal" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-hidden="true">
      <div class="modal__dialog">
        <header class="modal__head">
          <h2 id="tour-title"><i data-lucide="palmtree"></i> Book Your Tour</h2>
          <button class="icon-btn" type="button" data-close-ui aria-label="Close"><i data-lucide="x"></i></button>
        </header>
        <div class="modal__body">
          <form id="tour-form" class="form" novalidate>
            <div class="field">
              <label for="tb-name">Full Name <span class="req">*</span></label>
              <input id="tb-name" name="customerName" autocomplete="name" placeholder="e.g. Liam Carter" required>
              <span class="field__error">Please enter your name.</span>
            </div>
            <div class="field">
              <label for="tb-package">Tour Package <span class="req">*</span></label>
              <select id="tb-package" name="tourPackage" required>${tourOptions}</select>
            </div>
            <div class="field">
              <label for="tb-date">Tour Date <span class="req">*</span></label>
              <input id="tb-date" name="tourDate" type="date" required>
              <span class="field__error">Please choose a date (from tomorrow).</span>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="tb-adults">Adults <span class="req">*</span></label>
                <input id="tb-adults" name="adults" type="number" min="1" max="50" value="2" inputmode="numeric" required>
                <span class="field__error">Min. 1 adult.</span>
              </div>
              <div class="field">
                <label for="tb-children">Children <small>(4–12)</small></label>
                <input id="tb-children" name="children" type="number" min="0" max="50" value="0" inputmode="numeric">
              </div>
            </div>
            <div class="field">
              <label for="tb-hotel">Hotel for Pick-up <span class="req">*</span></label>
              <input id="tb-hotel" name="hotelPickup" placeholder="Hotel name & area (e.g. Padma Resort, Legian)" required>
              <span class="field__error">Please tell us where to pick you up.</span>
            </div>
            <div class="field">
              <label for="tb-request">Special Request</label>
              <textarea id="tb-request" name="specialRequest" placeholder="Dietary needs, child seat, flight number for airport transfer…"></textarea>
            </div>
            <div class="estimate"><span>Estimated total</span><strong data-tour-estimate>Rp 0</strong></div>
          </form>
        </div>
        <footer class="modal__foot">
          <div class="drawer__btns">
            <button type="button" class="btn btn--wa" data-book="WhatsApp"><i data-lucide="message-circle"></i> Book via WhatsApp</button>
            <button type="button" class="btn btn--outline" data-book="Email"><i data-lucide="mail"></i> Book via Email</button>
          </div>
          <p class="save-note"><i data-lucide="badge-check"></i> No prepayment needed — we confirm availability first.</p>
        </footer>
      </div>
    </div>`;

    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    while (wrap.firstElementChild) document.body.appendChild(wrap.firstElementChild);

    // min date = tomorrow
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const pad = (n) => String(n).padStart(2, "0");
    $("#tb-date").min = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    refreshIcons();
  }

  /* ---------------- Open / close UI ---------------- */
  let lastFocus = null;
  function openUI(el) {
    lastFocus = document.activeElement;
    closeUI(true);
    el.classList.add("is-open");
    el.setAttribute("aria-hidden", "false");
    $("[data-overlay]").classList.add("is-open");
    document.body.classList.add("no-scroll");
    setTimeout(() => {
      const first = el.querySelector("input, select, button");
      if (first) first.focus({ preventScroll: true });
    }, 350);
  }
  function closeUI(silent) {
    $$("#cart-drawer, #tour-modal").forEach((el) => {
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
    });
    const ov = $("[data-overlay]");
    if (ov) ov.classList.remove("is-open");
    document.body.classList.remove("no-scroll");
    if (!silent && lastFocus) lastFocus.focus({ preventScroll: true });
  }

  /* ---------------- Render cart ---------------- */
  function renderCart() {
    const items = Cart.read();
    const count = items.reduce((s, i) => s + i.qty, 0);

    $$("[data-cart-count]").forEach((el) => {
      el.textContent = count;
      el.classList.toggle("is-empty", count === 0);
      el.classList.remove("bump");
      void el.offsetWidth;
      if (count) el.classList.add("bump");
    });
    $$("[data-cart-total]").forEach((el) => (el.textContent = formatIDR(Cart.total())));
    const floating = $(".floating-cart");
    if (floating) floating.classList.toggle("is-visible", count > 0);

    const list = $("#cart-items");
    if (!list) return;
    if (!items.length) {
      list.innerHTML = `
        <div class="cart-empty">
          <div class="cart-empty__icon"><i data-lucide="cookie"></i></div>
          <p><strong>Your order is empty</strong><br>Add some golden waffles to get started!</p>
          <a href="menu.html" class="btn btn--primary btn--sm"><i data-lucide="utensils"></i> Browse Menu</a>
        </div>`;
    } else {
      list.innerHTML = items
        .map(
          (i) => `
        <div class="cart-line">
          <div class="cart-line__info">
            <strong>${escapeHTML(i.name)}</strong>
            <span>${formatIDR(i.price)}</span>
          </div>
          <div class="qty">
            <button type="button" data-qty="-1" data-id="${escapeHTML(i.id)}" aria-label="Decrease ${escapeHTML(i.name)}"><i data-lucide="${i.qty === 1 ? "trash-2" : "minus"}"></i></button>
            <output>${i.qty}</output>
            <button type="button" data-qty="1" data-id="${escapeHTML(i.id)}" aria-label="Increase ${escapeHTML(i.name)}"><i data-lucide="plus"></i></button>
          </div>
          <div class="cart-line__total">${formatIDR(i.qty * i.price)}</div>
        </div>`
        )
        .join("");
    }
    const form = $("#checkout-form");
    if (form) form.hidden = !items.length;
    $$("[data-checkout]").forEach((b) => (b.disabled = !items.length));
    refreshIcons();
  }

  /* ---------------- Order type behaviour ---------------- */
  function updateOrderTypeFields() {
    const form = $("#checkout-form");
    if (!form) return;
    const type = form.orderType.value;
    const label = $("[data-place-label]");
    const hint = $("[data-place-hint]");
    const input = form.tableOrHotel;
    $("[data-area-field]").hidden = type !== "Hotel Delivery";

    if (type === "Dine-in") {
      label.innerHTML = 'Table Number <span class="req">*</span>';
      input.placeholder = "e.g. Table 5";
      hint.textContent = "You'll find the number on your table.";
    } else if (type === "Hotel Delivery") {
      label.innerHTML = 'Hotel Name &amp; Room <span class="req">*</span>';
      input.placeholder = "e.g. Bali Mandira Beach Resort, Room 214";
      hint.textContent = "Delivery available in Legian, Kuta & Seminyak.";
    } else {
      label.innerHTML = "Pickup Time <small>(optional)</small>";
      input.placeholder = "e.g. 15:30 or ASAP";
      hint.textContent = "We'll have it ready at the counter.";
    }
  }

  function validate(form, rules) {
    let ok = true;
    rules.forEach(([name, test]) => {
      const input = form.elements[name];
      const field = input && input.closest(".field");
      const valid = test(input.value.trim());
      if (field) field.classList.toggle("has-error", !valid);
      if (!valid && ok) {
        input.focus();
        ok = false;
      }
    });
    return ok;
  }

  /* ============================================================
     WAFFLE CHECKOUT
     ============================================================ */
  async function handleCheckout(channel, btn) {
    const items = Cart.read();
    const form = $("#checkout-form");
    if (!items.length) return toast("Your order is empty.", "error");

    const type = form.orderType.value;
    const ok = validate(form, [
      ["customerName", (v) => v.length >= 2],
      ["tableOrHotel", (v) => type === "Takeaway" || v.length >= 1],
    ]);
    if (!ok) return toast("Please complete the required fields.", "error");

    const name = form.customerName.value.trim();
    const area = form.area.value;
    let place = form.tableOrHotel.value.trim();
    if (type === "Hotel Delivery") place = `${place} (${area})`;
    if (type === "Dine-in" && /^\d+$/.test(place)) place = "Table " + place;
    if (type === "Takeaway") place = place ? "Pickup: " + place : "Pickup: ASAP";
    const notes = form.notes.value.trim();
    const total = Cart.total();
    const itemsDetail = items.map((i) => `${i.qty}x ${i.name} (${formatIDR(i.qty * i.price)})`).join("; ");
    const clientRef = makeClientRef();

    setLoading(btn, true, "Saving order…");
    $$("[data-checkout]").forEach((b) => (b.disabled = true));

    const result = await sendToSheet({
      type: "order",
      clientRef,
      customerName: name,
      orderType: type,
      tableOrHotel: place,
      itemsDetail,
      totalAmount: total,
      notes,
      channel,
    });
    const orderId = result.ok ? result.id : fallbackId("WM");

    const lines = items.map((i) => `• ${i.qty}x ${i.name} — ${formatIDR(i.qty * i.price)}`).join("\n");
    const placeLabel = type === "Dine-in" ? "Table" : type === "Hotel Delivery" ? "Hotel" : "Pickup";
    const divider = "━━━━━━━━━━━━━━━━";

    const waText =
      `🧇 *WAFFLEMAN LEGIAN — NEW ORDER*\n${divider}\n` +
      `*Order ID:* ${orderId}\n*Name:* ${name}\n*Order Type:* ${type}\n*${placeLabel}:* ${place.replace(/^Pickup: /, "")}\n` +
      `${divider}\n*Items:*\n${lines}\n${divider}\n` +
      `*TOTAL: ${formatIDR(total)}*\n` +
      (notes ? `\n📝 *Notes:* ${notes}\n` : "") +
      `\nPlease confirm my order. Thank you! 🙏`;

    const emailBody =
      `Hello Waffleman Legian,\n\nI would like to place the following order:\n\n` +
      `Order ID   : ${orderId}\nName       : ${name}\nOrder Type : ${type}\n${placeLabel.padEnd(11)}: ${place.replace(/^Pickup: /, "")}\n\n` +
      `ITEMS\n------------------------------\n${lines.replace(/•/g, "-")}\n------------------------------\n` +
      `TOTAL      : ${formatIDR(total)}\n` +
      (notes ? `\nNotes: ${notes}\n` : "") +
      `\nPlease confirm my order.\n\nThank you,\n${name}`;

    Cart.clear();
    form.reset();
    updateOrderTypeFields();
    setLoading(btn, false);
    closeUI(true);
    toast(`Order ${orderId} saved! Opening ${channel}…`, "success", 4000);

    setTimeout(
      () => openChannel(channel, { waText, subject: `Waffle Order ${orderId} — ${name}`, emailBody }),
      400
    );
  }

  /* ============================================================
     TOUR BOOKING
     ============================================================ */
  function tourEstimate() {
    const form = $("#tour-form");
    const t = TOUR_PACKAGES[form.tourPackage.value];
    const adults = Math.max(0, parseInt(form.adults.value, 10) || 0);
    const children = Math.max(0, parseInt(form.children.value, 10) || 0);
    if (!t) return { total: 0, label: "—" };
    if (t.flat) return { total: t.flat, label: `${formatIDR(t.flat)} ${t.flatLabel}` };
    const total = adults * t.adult + children * t.child;
    return { total, label: formatIDR(total) };
  }
  function updateEstimate() {
    const el = $("[data-tour-estimate]");
    if (el) el.textContent = tourEstimate().label;
  }

  function openTourModal(key) {
    const form = $("#tour-form");
    if (key && TOUR_PACKAGES[key]) form.tourPackage.value = key;
    updateEstimate();
    openUI($("#tour-modal"));
  }

  async function handleBooking(channel, btn) {
    const form = $("#tour-form");
    const minDate = form.tourDate.min;
    const ok = validate(form, [
      ["customerName", (v) => v.length >= 2],
      ["tourDate", (v) => !!v && v >= minDate],
      ["adults", (v) => parseInt(v, 10) >= 1],
      ["hotelPickup", (v) => v.length >= 2],
    ]);
    if (!ok) return toast("Please complete the required fields.", "error");

    const pkg = TOUR_PACKAGES[form.tourPackage.value];
    const data = {
      customerName: form.customerName.value.trim(),
      tourPackage: pkg.name,
      tourDate: form.tourDate.value,
      adults: parseInt(form.adults.value, 10) || 1,
      children: parseInt(form.children.value, 10) || 0,
      hotelPickup: form.hotelPickup.value.trim(),
      specialRequest: form.specialRequest.value.trim(),
    };
    const est = tourEstimate();
    const prettyDate = new Date(data.tourDate + "T00:00:00").toLocaleDateString("en-GB", {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });

    setLoading(btn, true, "Saving booking…");
    $$("[data-book]").forEach((b) => (b.disabled = true));

    const result = await sendToSheet({ type: "tour", clientRef: makeClientRef(), channel, ...data });
    const bookingId = result.ok ? result.id : fallbackId("TR");
    const divider = "━━━━━━━━━━━━━━━━";

    const waText =
      `🌴 *WAFFLEMAN TOURS — BOOKING REQUEST*\n${divider}\n` +
      `*Booking ID:* ${bookingId}\n*Name:* ${data.customerName}\n${divider}\n` +
      `🚩 *Package:* ${data.tourPackage}\n📅 *Date:* ${prettyDate}\n` +
      `👥 *Guests:* ${data.adults} Adult(s), ${data.children} Child(ren)\n` +
      `🏨 *Hotel Pick-up:* ${data.hotelPickup}\n` +
      `💰 *Estimated Total:* ${est.label}\n` +
      (data.specialRequest ? `📝 *Special Request:* ${data.specialRequest}\n` : "") +
      `${divider}\nPlease confirm availability. Thank you! 🙏`;

    const emailBody =
      `Hello Waffleman Tours Team,\n\nI would like to request the following tour booking:\n\n` +
      `Booking ID      : ${bookingId}\nName            : ${data.customerName}\n` +
      `Tour Package    : ${data.tourPackage}\nTour Date       : ${prettyDate}\n` +
      `Adults          : ${data.adults}\nChildren        : ${data.children}\n` +
      `Hotel Pick-up   : ${data.hotelPickup}\nEstimated Total : ${est.label}\n` +
      (data.specialRequest ? `Special Request : ${data.specialRequest}\n` : "") +
      `\nPlease confirm availability and pick-up time.\n\nKind regards,\n${data.customerName}`;

    form.reset();
    setLoading(btn, false);
    $$("[data-book]").forEach((b) => (b.disabled = false));
    closeUI(true);
    toast(`Booking ${bookingId} saved! Opening ${channel}…`, "success", 4000);

    setTimeout(
      () => openChannel(channel, { waText, subject: `Tour Booking ${bookingId} — ${data.tourPackage}`, emailBody }),
      400
    );
  }

  /* ============================================================
     Event delegation (works with async-loaded header/footer)
     ============================================================ */
  function bindEvents() {
    document.addEventListener("click", (e) => {
      const t = e.target;

      const addBtn = t.closest("[data-add-to-cart]");
      if (addBtn) {
        const { id, name, price } = addBtn.dataset;
        Cart.add({ id, name, price });
        addBtn.classList.add("is-added");
        setTimeout(() => addBtn.classList.remove("is-added"), 900);
        toast(`${name} added to your order`, "success", 2000);
        return;
      }
      if (t.closest("[data-open-cart]")) { renderCart(); openUI($("#cart-drawer")); return; }
      if (t.closest("[data-close-ui]") || t.closest("[data-overlay]")) { closeUI(); return; }

      const qtyBtn = t.closest("[data-qty]");
      if (qtyBtn) { Cart.change(qtyBtn.dataset.id, Number(qtyBtn.dataset.qty)); return; }

      const coBtn = t.closest("[data-checkout]");
      if (coBtn) { handleCheckout(coBtn.dataset.checkout, coBtn); return; }

      const bookOpen = t.closest("[data-book-tour]");
      if (bookOpen) { e.preventDefault(); openTourModal(bookOpen.dataset.bookTour); return; }

      const bookBtn = t.closest("[data-book]");
      if (bookBtn) { handleBooking(bookBtn.dataset.book, bookBtn); return; }
    });

    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeUI(); });

    document.addEventListener("change", (e) => {
      if (e.target.name === "orderType") updateOrderTypeFields();
      if (e.target.closest("#tour-form")) updateEstimate();
    });
    document.addEventListener("input", (e) => {
      const field = e.target.closest(".field.has-error");
      if (field) field.classList.remove("has-error");
      if (e.target.closest("#tour-form")) updateEstimate();
    });

    // Keep cart in sync across tabs
    window.addEventListener("storage", (e) => { if (e.key === CART_STORAGE_KEY) renderCart(); });
    document.addEventListener("components:loaded", renderCart);
  }

  function init() {
    injectUI();
    bindEvents();
    renderCart();
    updateOrderTypeFields();
    // Deep link: tours.html?book=kintamani-cycling
    const book = new URLSearchParams(location.search).get("book");
    if (book && TOUR_PACKAGES[book]) setTimeout(() => openTourModal(book), 300);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
