// The admin dashboard. Plain JavaScript, no build step: the server sends this file as it is.
// Everything shown comes from /admin/api (server/src/admin.ts). Text from the server is always
// set as text, never as HTML.

const root = document.getElementById("app");
const tipBox = document.getElementById("tip");
const toastBox = document.getElementById("toast");

// MARK: Building blocks

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "class") el.className = value;
    else if (name === "style") for (const [key, set] of Object.entries(value)) key.startsWith("--") ? el.style.setProperty(key, set) : (el.style[key] = set);
    else if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
    else el.setAttribute(name, value === true ? "" : value);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== null) el.setAttribute(name, value);
  for (const kid of kids.flat()) if (kid) el.append(kid);
  return el;
}

const paths = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  person: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  message: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  card: "M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20",
  voice: "M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  pulse: "M22 12h-4l-3 9L9 3l-3 9H2",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  refresh: "M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6",
  out: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  back: "M19 12H5M12 19l-7-7 7-7",
  left: "M15 18l-6-6 6-6",
  right: "M9 18l6-6-6-6",
  check: "M20 6 9 17l-5-5",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  plus: "M12 5v14M5 12h14",
  spark: "M12 3l1.9 5.6 5.6 1.9-5.6 1.9L12 18l-1.9-5.6-5.6-1.9 5.6-1.9z",
  heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  funnel: "M3 4h18l-7 8.5V19l-4 2v-8.5z",
  coin: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9.2c-.6-.9-1.7-1.4-3-1.4-1.8 0-3 .9-3 2.2 0 3 6 1.4 6 4.2 0 1.300-1.3 2.200-3 2.200-1.400 0-2.600-.600-3.200-1.600M12 6v1.800M12 16.400V18",
  gauge: "M12 14l4-4M5.6 18.400a9 9 0 1 1 12.800 0",
  brain: "M12 3l1.900 5.600 5.600 1.900-5.600 1.900L12 18l-1.900-5.600-5.600-1.900 5.600-1.900zM19 15l.700 2.300L22 18l-2.300.700L19 21l-.700-2.300L16 18l2.300-.700z",
  lock: "M6 11h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V7a4 4 0 0 1 8 0v4",
  mail: "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM22 7l-10 7L2 7",
  down: "M12 3v12M7 10l5 5 5-5M5 21h14",
  ear: "M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 0 1-7 0M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4",
};

function icon(name, size = 20) {
  return s("svg", { class: "icon", viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" }, s("path", { d: paths[name] }));
}

const number = new Intl.NumberFormat("en");
const n = (value) => number.format(value ?? 0);
const dollars = new Intl.NumberFormat("en", { style: "currency", currency: "USD" });
const usd = (value) => dollars.format(value ?? 0).replace("-", "−");
/** 1,284 stays as it is; 12,900 becomes 12.9K. */
const compact = (value) => ((value ?? 0) < 10_000 ? n(value) : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value));
const share = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (count, one, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const dayText = (day, options = { month: "short", day: "numeric" }) => new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const dateText = (value) => (value ? new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value)) : "Never");

function ago(value) {
  if (!value) return "Never";
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  const days = Math.round(minutes / 1440);
  return days < 45 ? plural(days, "day") + " ago" : dateText(value);
}

const plans = {
  active: { label: "Paid", colour: "var(--green)", text: "#12714b", say: "Subscribed" },
  ending: { label: "Ending", colour: "var(--amber)", text: "#8f5600", say: "Cancelled, still has access" },
  expired: { label: "Ended", colour: "var(--rose)", text: "#b32d36", say: "Subscription ended" },
  none: { label: "Free", colour: "var(--ink-faint)", text: "var(--ink-soft)", say: "Never subscribed" },
};
const kinds = {
  dayOne: { label: "First day", icon: "spark", colour: "var(--accent)" },
  gymDay: { label: "A day they planned", icon: "sun", colour: "var(--blue)" },
  afterMiss: { label: "After a missed day", icon: "refresh", colour: "var(--amber)" },
  onStreak: { label: "On a streak", icon: "bolt", colour: "var(--green)" },
  restDay: { label: "A rest day", icon: "moon", colour: "var(--violet)" },
  struggling: { label: "Asked for one", icon: "heart", colour: "var(--rose)" },
};
const said = {
  helpful: { label: "Helped", colour: "var(--green)", text: "#12714b" },
  notForMe: { label: "Not for me", colour: "var(--blue)", text: "#1f66ab" },
  tooHarsh: { label: "Too harsh", colour: "var(--rose)", text: "#b32d36" },
  tooGeneric: { label: "Too general", colour: "var(--amber)", text: "#8f5600" },
};
/** "com.ebenezer.futureme.yearly" is shown as "Yearly". */
const productName = (id) => { const last = (id ?? "").split(".").pop(); return last ? last.slice(0, 1).toUpperCase() + last.slice(1).replaceAll("_", " ") : "Unknown product"; };
const approachNames = { encourage: "Encourage", challenge: "Challenge", comfort: "Comfort", reflect: "Reflect", practical: "Practical", celebrate: "Celebrate", unknown: "Not recorded" };

function chip(label, colour, text) {
  return h("span", { class: "chip", style: { "--c": colour, "--t": text } }, label);
}
const planChip = (state) => chip(plans[state].label, plans[state].colour, plans[state].text);

function tip(target, title, lines = []) {
  const show = (event) => {
    tipBox.replaceChildren(h("b", {}, title), ...lines.map((line) => h("span", {}, line, h("br"))));
    tipBox.hidden = false;
    const box = tipBox.getBoundingClientRect();
    tipBox.style.left = `${Math.max(8, Math.min(window.innerWidth - box.width - 8, event.clientX - box.width / 2))}px`;
    tipBox.style.top = `${Math.max(8, event.clientY - box.height - 14)}px`;
  };
  target.addEventListener("pointermove", show);
  target.addEventListener("pointerleave", () => (tipBox.hidden = true));
  return target;
}

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastBox.hidden = true), 3200);
}

const card = (title, note, ...kids) => h("section", { class: "card" }, title && h("header", {}, h("h2", {}, title), note && h("p", {}, note)), ...kids);
const empty = (title, text) => h("div", { class: "empty" }, h("b", {}, title), text);
const bar = (part, whole, tone = "") => h("div", { class: `bar ${tone}` }, h("i", { style: { width: `${whole > 0 ? Math.max(part > 0 ? 3 : 0, (part / whole) * 100) : 0}%` } }));

function tile({ label, value, small, glyph, part, whole, tone, note, end }) {
  return h("section", { class: "card tile" },
    h("div", { class: "label" }, label, glyph && h("span", { class: "bubble" }, icon(glyph, 17))),
    h("div", { class: "value" }, value, small && h("small", {}, ` ${small}`)),
    whole !== undefined && bar(part, whole, tone),
    (note || end) && h("div", { class: "note" }, note, end && h("b", {}, end)),
  );
}

function line(name, count, whole, end, tone = "ink") {
  return h("div", { class: "line" }, h("div", { class: "name" }, name, h("b", {}, end ?? n(count))), bar(count, whole, tone));
}

// MARK: Charts

/** Thin rounded bars, the app's own look: a grey bar for the whole, an orange one for the part. */
function bars(days, { whole, part, wholeName, partName, height = 150, mark }) {
  const width = 720;
  const slot = width / days.length;
  const thick = Math.min(10, slot * 0.46);
  const top = Math.max(1, ...days.map(whole));
  const floor = height - 22;
  const size = (value) => (value > 0 ? Math.max(8, (value / top) * (floor - 6)) : 0);
  const svg = s("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `${wholeName} and ${partName} for each of the last ${days.length} days` },
    s("defs", {}, s("linearGradient", { id: "fade", x1: 0, y1: 0, x2: 0, y2: 1 }, s("stop", { offset: 0, "stop-color": "#ff5a16" }), s("stop", { offset: 1, "stop-color": "#ffc9ae" }))));
  days.forEach((day, index) => {
    const x = index * slot + slot / 2;
    const all = size(whole(day));
    const some = size(part(day));
    const group = s("g", {},
      s("rect", { x: x - thick / 2, y: floor - Math.max(all, 6), width: thick, height: Math.max(all, 6), rx: thick / 2, fill: "rgba(20,20,19,.12)" }),
      some > 0 && s("rect", { x: x - thick / 2, y: floor - some, width: thick, height: some, rx: thick / 2, fill: "url(#fade)" }),
      mark && mark(day, x, floor + 9),
      s("rect", { class: "hit", x: index * slot, y: 0, width: slot, height }),
    );
    tip(group, dayText(day.day, { weekday: "short", month: "short", day: "numeric" }), [`${n(whole(day))} ${wholeName}`, `${n(part(day))} ${partName}`]);
    svg.append(group);
    if (index === 0 || index === days.length - 1 || index === Math.floor(days.length / 2)) {
      svg.append(s("text", { x, y: height - 1, "text-anchor": index === 0 ? "start" : index === days.length - 1 ? "end" : "middle" }, dayText(day.day)));
    }
  });
  return h("div", { class: "chart" }, svg);
}

/** Columns for one count a day, with a light scale behind them. */
function columns(days, value, name, { height = 190, width = 720, colour = "var(--ink)", format } = {}) {
  const left = 34;
  const floor = height - 22;
  const slot = (width - left) / days.length;
  const thick = Math.min(12, slot * 0.5);
  const peak = Math.max(1, ...days.map(value));
  // Steps of 1, 2 or 5 times a power of ten, so the scale reads cleanly whatever the size.
  const rough = peak / 3;
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const step = Math.max(1, [1, 2, 5, 10].map((size) => size * power).find((size) => size >= rough));
  const top = step * 3;
  const y = (amount) => floor - (amount / top) * (floor - 10);
  const svg = s("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `${name} for each of the last ${days.length} days` });
  for (let tick = 0; tick <= 3; tick++) {
    svg.append(s("line", { class: "grid-line", x1: left, x2: width, y1: y(tick * step), y2: y(tick * step) }), s("text", { x: left - 8, y: y(tick * step) + 4, "text-anchor": "end" }, compact(tick * step)));
  }
  days.forEach((day, index) => {
    const x = left + index * slot + slot / 2;
    const amount = value(day);
    const tall = amount > 0 ? Math.max(4, floor - y(amount)) : 0;
    const group = s("g", {},
      tall > 0 && s("path", { d: `M${x - thick / 2} ${floor}v${-(tall - 4)}a4 4 0 0 1 4-4h${thick - 8}a4 4 0 0 1 4 4v${tall - 4}z`, fill: colour }),
      s("rect", { class: "hit", x: left + index * slot, y: 0, width: slot, height }),
    );
    tip(group, dayText(day.day, { weekday: "short", month: "short", day: "numeric" }), [format ? format(amount) : `${n(amount)} ${name}`]);
    svg.append(group);
    if (index % 7 === days.length % 7 - 1 || (days.length % 7 === 0 && index % 7 === 6)) svg.append(s("text", { x, y: height - 1, "text-anchor": "middle" }, dayText(day.day)));
  });
  return h("div", { class: "chart" }, svg);
}

/** Rings of dots around one number. The inner ring fills as far as `rate` (0 to 1). */
function ring(value, caption, rate, bits) {
  const svg = s("svg", { viewBox: "0 0 300 300", role: "img", "aria-label": `${value} ${caption}` },
    s("defs", {},
      s("radialGradient", { id: "glow" }, s("stop", { offset: 0.66, "stop-color": "#ff5a16", "stop-opacity": 0.9 }), s("stop", { offset: 1, "stop-color": "#ff5a16", "stop-opacity": 0 })),
      s("radialGradient", { id: "core", cx: 0.5, cy: 0.42 }, s("stop", { offset: 0, "stop-color": "#2e2924" }), s("stop", { offset: 1, "stop-color": "#141413" }))));
  const dots = (radius, total, size, paint) => {
    for (let index = 0; index < total; index++) {
      const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
      svg.append(s("circle", { cx: 150 + radius * Math.cos(angle), cy: 150 + radius * Math.sin(angle), r: size, ...paint(index / total) }));
    }
  };
  dots(141, 84, 1, () => ({ fill: "#141413", opacity: 0.16 }));
  dots(127, 66, 1.5, () => ({ fill: "#ff5a16", opacity: 0.4 }));
  dots(112, 52, 2.3, () => ({ fill: "#ff5a16", opacity: 0.7 }));
  dots(95, 38, 3.7, (at) => (at < rate ? { fill: "#ff5a16" } : { fill: "#141413", opacity: 0.14 }));
  svg.append(
    s("circle", { cx: 150, cy: 150, r: 80, fill: "url(#glow)" }),
    s("circle", { cx: 150, cy: 150, r: 64, fill: "url(#core)" }),
    s("text", { class: "num", x: 150, y: 160, "text-anchor": "middle" }, value),
    s("text", { class: "cap", x: 150, y: 181, "text-anchor": "middle" }, caption),
  );
  return h("div", { class: "ring" }, svg, bits.map((bit, index) =>
    h("div", { class: `bit ${"abcd"[index]}` }, h("i", { style: { "--c": bit.colour } }, icon(bit.icon, 15)), h("div", {}, bit.label, h("b", {}, bit.value)))));
}

/** One tick for each hour of the day. The busiest hour is the orange one. */
function hours(counts) {
  const width = 360;
  const peak = Math.max(...counts);
  const busiest = peak > 0 ? counts.indexOf(peak) : -1;
  const svg = s("svg", { viewBox: `0 0 ${width} 84`, role: "img", "aria-label": "How many people get their first message at each hour" });
  svg.append(s("rect", { x: 0, y: 40, width, height: 6, rx: 3, fill: "rgba(20,20,19,.08)" }));
  counts.forEach((count, hour) => {
    const x = 10 + (hour / 23) * (width - 20);
    const tall = count > 0 ? 8 + (count / peak) * 22 : 0;
    const group = s("g", {},
      hour === busiest
        ? s("rect", { x: x - 9, y: 35, width: 18, height: 16, rx: 5, fill: "#ff5a16" })
        : tall > 0 && s("rect", { x: x - 1.5, y: 43 - tall / 2, width: 3, height: tall, rx: 1.5, fill: "#141413" }),
      s("rect", { x: x - 1, y: 62, width: 1.5, height: hour % 6 === 0 ? 10 : 6, fill: "rgba(20,20,19,.3)" }),
      s("rect", { class: "hit", x: x - 10, y: 0, width: 20, height: 84 }),
    );
    tip(group, `${String(hour).padStart(2, "0")}:00`, [plural(count, "person", "people")]);
    svg.append(group);
    if (hour % 6 === 0) svg.append(s("text", { x, y: 84, "text-anchor": hour === 0 ? "start" : "middle" }, `${String(hour).padStart(2, "0")}:00`));
  });
  return h("div", { class: "chart" }, svg);
}

/** An arc that fills from the left as far as `rate` (0 to 1). */
function gauge(rate, label) {
  const point = (at, radius = 130) => {
    const angle = ((160 - 140 * at) * Math.PI) / 180;
    return [170 + radius * Math.cos(angle), 168 - radius * Math.sin(angle)];
  };
  const arc = (to) => {
    const [x0, y0] = point(0);
    const [x1, y1] = point(to);
    return `M${x0} ${y0}A130 130 0 0 1 ${x1} ${y1}`;
  };
  const [kx, ky] = point(Math.max(0.02, rate));
  return s("svg", { viewBox: "0 0 340 180", role: "img", "aria-label": `${Math.round(rate * 100)} percent` },
    s("path", { d: arc(1), fill: "none", stroke: "rgba(20,20,19,.3)", "stroke-width": 1.5, "stroke-dasharray": "5 8", "stroke-linecap": "round" }),
    s("path", { d: `${arc(1)}L${point(1, 96).join(" ")}A96 96 0 0 0 ${point(0, 96).join(" ")}z`, fill: "rgba(20,20,19,.05)" }),
    rate > 0 && s("path", { d: arc(rate), fill: "none", stroke: "#ff5a16", "stroke-width": 6, "stroke-linecap": "round" }),
    s("circle", { cx: kx, cy: ky, r: 13, fill: "#fff", stroke: "rgba(20,20,19,.08)" }),
    s("circle", { cx: kx, cy: ky, r: 4.5, fill: "#ff5a16" }),
    s("text", { class: "num", x: 170, y: 158, "text-anchor": "middle" }, label),
  );
}

// MARK: Talking to the server

async function api(path, options = {}) {
  const response = await fetch(`/admin/api/${path}`, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers: options.body ? { "content-type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 401 && path !== "login") {
    door();
    throw new Error("signed_out");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? "failed"), { status: response.status });
  return data;
}

// MARK: Signing in

function door() {
  const wrong = h("div", { class: "wrong", role: "alert" });
  const field = h("input", { type: "password", placeholder: "Password", autocomplete: "current-password", "aria-label": "Password", required: true });
  const button = h("button", { class: "pill", type: "submit" }, icon("spark", 18), "Open dashboard");
  const form = h("form", {
    onsubmit: async (event) => {
      event.preventDefault();
      button.disabled = true;
      try {
        await api("login", { method: "POST", body: { password: field.value } });
        start();
      } catch (error) {
        wrong.textContent = error.status === 429 ? "Too many tries. Wait ten minutes." : error.status === 401 ? "That password is not right." : "Could not sign in. Try again.";
        button.disabled = false;
        field.select();
      }
    },
  }, h("img", { src: "/admin/icon.png", alt: "" }), h("h1", {}, "Morrow me"), h("p", {}, "Admin dashboard"), field, button, wrong);
  root.replaceChildren(h("main", { class: "door" }, form));
  field.focus();
}

// MARK: The frame around every screen

const screens = [
  { path: "", name: "Overview", icon: "home", title: "Morrow me", note: "How the app is doing today" },
  { path: "people", name: "People", icon: "people", title: "People", note: "Everyone with an account" },
  { path: "waitlist", name: "Waitlist", icon: "mail", title: "Waitlist", note: "People who asked on the website to be told when the app is out" },
  { path: "journey", name: "Where people stop", icon: "funnel", title: "Where people stop", note: "From a new account to a subscription, screen by screen" },
  { path: "messages", name: "Messages", icon: "message", title: "Messages", note: "How they are made and how they land" },
  { path: "plans", name: "Revenue", icon: "coin", title: "Revenue", note: "Money in, who pays, and streak restores" },
  { path: "usage", name: "Usage", icon: "gauge", title: "Usage", note: "How much the app is used, and what that takes" },
  { path: "voices", name: "Voices", icon: "voice", title: "Voices", note: "Who speaks, and voice copies" },
  { path: "setup", name: "Setup questions", icon: "list", title: "Setup questions", note: "What the app asks, and what gets answered" },
  { path: "writer", name: "AI writer", icon: "brain", title: "AI writer", note: "The rules, lessons and data every message is written from" },
  { path: "lock", name: "App lock", icon: "lock", title: "App lock", note: "Pause the app, or ask old versions to update" },
  { path: "system", name: "System", icon: "pulse", title: "System", note: "Keys, switches and what is stored" },
];
const draw = {};
let view;
let statusBox;
let countBox;

function route() {
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [screen = "", id] = path.split("/");
  return { screen, id, query: new URLSearchParams(query) };
}
const go = (path, query) => {
  const text = query ? new URLSearchParams(Object.entries(query).filter(([, value]) => value !== "" && value !== undefined && value !== null)).toString() : "";
  location.hash = `#/${path}${text ? `?${text}` : ""}`;
};

function frame() {
  const here = route();
  const screen = screens.find((item) => item.path === here.screen) ?? screens[0];
  const search = h("input", { type: "search", placeholder: "Find a person by first name", "aria-label": "Find a person", value: here.screen === "people" ? (here.query.get("q") ?? "") : "" });
  view = h("div", { class: "stack" }, h("div", { class: "wait" }, "Loading…"));
  statusBox = h("div", { class: "status" });

  root.replaceChildren(h("div", { class: "shell" },
    h("aside", { class: "side" },
      h("a", { class: "brand", href: "#/" }, h("img", { src: "/admin/icon.png", alt: "" }), h("div", {}, h("b", {}, "Morrow me"), h("span", {}, "Admin"))),
      h("nav", { class: "nav", "aria-label": "Sections" }, h("small", {}, "Manage"),
        screens.map((item) => h("a", { href: `#/${item.path}`, class: item === screen ? "on" : "", "aria-current": item === screen ? "page" : undefined },
          h("span", { class: "bubble" }, icon(item.icon, 18)), h("span", {}, item.name),
          item.path === "people" && (countBox = h("span", { class: "count", hidden: true }))))),
      statusBox),
    h("main", { class: "main" },
      h("header", { class: "top" },
        here.id && h("a", { class: "round", href: `#/${screen.path}`, "aria-label": `Back to ${screen.name}` }, icon("back")),
        h("div", { class: "titles" }, h("h1", {}, screen.title), h("p", {}, screen.note)),
        h("form", { class: "search", role: "search", onsubmit: (event) => { event.preventDefault(); go("people", { q: search.value.trim() }); } }, icon("search", 18), search),
        h("button", { class: "round", "aria-label": "Load again", title: "Load again", onclick: () => frame() }, icon("refresh")),
        h("button", { class: "round", "aria-label": "Sign out", title: "Sign out", onclick: async () => { await api("logout", { method: "POST", body: {} }); door(); } }, icon("out"))),
      view)));
  paintStatus();

  const target = view;
  const show = (...kids) => target === view && target.replaceChildren(...kids);
  (draw[here.id ? `${screen.path}/one` : screen.path] ?? draw[""])(show, here).catch((error) => {
    if (error.message !== "signed_out") show(empty("This could not be loaded", error.status === 404 ? "It may have been deleted." : "Check that the server is running, then load again."));
  });
}

/** The overview numbers, kept for the side bar. */
let glance;
function paintStatus() {
  if (!statusBox) return;
  if (!glance) return statusBox.replaceChildren(h("b", {}, "Service status"), h("p", {}, "Checking…"));
  countBox.textContent = n(glance.people.total);
  countBox.hidden = glance.people.total === 0;
  const off = [!glance.status.writer && "the writer", !glance.status.voice && "the voice", !glance.status.payments && "subscription updates"].filter(Boolean);
  statusBox.replaceChildren(
    h("b", {}, "Service status", h("span", { class: `live ${off.length ? "warn" : ""}` })),
    h("p", {}, off.length ? h("a", { href: "#/system" }, `Not set up: ${off.join(", ")}`) : "Everything is working"));
}

// MARK: Overview

draw[""] = async (show) => {
  const data = (glance = await api("overview"));
  paintStatus();
  const days = data.days;
  const written = days.reduce((sum, day) => sum + day.written, 0);
  const heard = days.reduce((sum, day) => sum + day.heard, 0);
  const paying = data.plans.active + data.plans.ending;
  const change = data.people.last7 - data.people.previous7;
  const feedbackTotal = Object.values(data.feedback).reduce((sum, value) => sum + value, 0);
  const off = [!data.status.writer, !data.status.voice, !data.status.payments].filter(Boolean).length;

  const week = days.slice(-7);
  let picked = week.length - 1;
  const dayBox = h("div", {});
  const strip = h("div", { class: "week", role: "tablist", "aria-label": "Pick a day" });
  const paintDay = () => {
    const day = week[picked];
    strip.replaceChildren(...week.map((item, index) => h("button", { class: index === picked ? "on" : "", role: "tab", "aria-selected": index === picked, onclick: () => { picked = index; paintDay(); } },
      dayText(item.day, { weekday: "short" }), h("b", {}, dayText(item.day, { day: "numeric" })))));
    dayBox.replaceChildren(ring(n(day.heard), "Heard", day.written ? day.heard / day.written : 0, [
      { label: "Written", value: n(day.written), icon: "pen", colour: "var(--violet)" },
      { label: "New people", value: n(day.joined), icon: "person", colour: "var(--accent)" },
      { label: "Said they did it", value: n(day.didIt), icon: "check", colour: "var(--green)" },
      { label: "Asked for one", value: n(day.extra), icon: "heart", colour: "var(--rose)" },
    ]));
  };
  paintDay();

  const topGoal = Math.max(1, ...data.goals.map((goal) => goal.count));

  show(
    h("div", { class: "grid three" },
      tile({ label: "People", glyph: "people", value: n(data.people.total), part: data.people.setUp, whole: data.people.total, tone: "ink",
        note: `${n(data.people.setUp)} finished setup`, end: `${change >= 0 ? "+" : "−"}${n(Math.abs(change))} vs last week` }),
      tile({ label: "Subscribers", glyph: "card", value: n(paying), part: paying, whole: data.people.total, tone: "green",
        note: `${share(paying, data.people.total)}% of everyone`, end: data.plans.ending ? `${n(data.plans.ending)} ending` : "None ending" }),
      tile({ label: "Listening this week", glyph: "ear", value: n(data.listening.week), small: "people", part: data.listening.week, whole: data.people.setUp, tone: "blue",
        note: `${share(data.listening.week, data.people.setUp)}% of those set up`, end: `${n(data.listening.day)} in the last day` })),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        h("section", { class: "card" },
          h("div", { class: "state" }, "Service status", h("span", { class: `live ${off ? "warn" : ""}` })),
          h("p", {}, off ? h("a", { href: "#/system" }, `${plural(off, "thing")} not set up. See System.`) : "Everything is working"),
          h("div", { class: "hero" }, h("div", { class: "big" }, share(heard, written), h("small", {}, "%")),
            h("div", { class: "say" }, "Heard", h("small", {}, `${n(heard)} of ${n(written)} messages, last 30 days`))),
          written ? bars(days, { whole: (day) => day.written, part: (day) => day.heard, wholeName: "written", partName: "heard" }) : empty("No messages yet", "They show up here once people start listening."),
          h("div", { class: "key" }, h("span", {}, h("i", { class: "line", style: { "--c": "var(--accent)" } }), "Heard"), h("span", {}, h("i", { class: "line", style: { "--c": "var(--track)" } }), "Written"))),
        card("New people", "Accounts made each day, last 30 days", columns(days, (day) => day.joined, "new")),
        h("div", { class: "grid two" },
          card("What people work toward", `${n(data.people.setUp)} set up`,
            data.goals.length
              ? h("div", { class: "lines" }, data.goals.slice(0, 6).map((goal) => line(goal.title, goal.count, topGoal, undefined, "")))
              : h("p", { class: "hint" }, "Goals show up once people finish setup.")),
          card("What people said", feedbackTotal ? `${share(data.feedback.helpful, feedbackTotal)}% helped, last 30 days` : "Last 30 days",
            feedbackTotal ? h("div", { class: "lines" }, Object.entries(said).map(([key, item]) => line(item.label, data.feedback[key], feedbackTotal))) : h("p", { class: "hint" }, "Nobody has rated a message yet.")))),
      h("div", { class: "stack" },
        h("section", { class: "plain" }, h("header", {}, h("h2", {}, "Day by day"), h("span", { class: "end" }, "Each person's own day")), strip),
        h("section", { class: "card" }, dayBox),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Newest people"), h("a", { class: "end", href: "#/people" }, "See all")),
          data.latest.length
            ? h("div", { class: "rows" }, data.latest.map((person) => personRow(person, true)))
            : empty("Nobody yet", "New accounts show up here.")),
        card("When the first message arrives", "By the hour people chose", hours(data.hours)))));
};

// MARK: People

function personRow(person, short = false) {
  const name = person.firstName || "No name yet";
  return h("a", { class: "row", href: `#/people/${person.id}` },
    h("span", { class: "dot soft", style: { "--c": "var(--accent-deep)" } }, (person.firstName || "?").slice(0, 1).toUpperCase()),
    h("span", { class: "what" }, h("b", {}, name, person.test && h("span", { class: "tag" }, "Test")), h("span", {}, person.goal ?? "Has not finished setup")),
    !short && h("span", { class: "cell wide-only" }, h("b", {}, dateText(person.joined)), person.timeZone ?? ""),
    !short && h("span", { class: "cell" }, h("b", {}, `${n(person.heard)} of ${n(person.messages)}`), "heard"),
    !short && h("span", { class: "cell wide-only" }, h("b", {}, ago(person.lastHeard)), "last listened"),
    short && h("span", { class: "cell", style: { width: "auto", textAlign: "right" } }, ago(person.joined)),
    planChip(person.plan));
}

function pager(data, to) {
  if (data.pages <= 1) return null;
  return h("div", { class: "pager" },
    h("button", { class: "round", "aria-label": "Earlier page", disabled: data.page <= 1, onclick: () => to(data.page - 1) }, icon("left")),
    `Page ${data.page} of ${data.pages}`,
    h("button", { class: "round", "aria-label": "Next page", disabled: data.page >= data.pages, onclick: () => to(data.page + 1) }, icon("right")));
}

function tabs(options, current, pick) {
  return h("div", { class: "seg", role: "tablist" }, Object.entries(options).map(([key, label]) =>
    h("button", { class: key === current ? "on" : "", role: "tab", "aria-selected": key === current, onclick: () => pick(key) }, label)));
}

draw.people = async (show, here) => {
  const q = here.query.get("q") ?? "";
  const which = here.query.get("show") ?? "all";
  const data = await api(`people?${new URLSearchParams({ q, show: which, page: here.query.get("page") ?? "1" })}`);
  show(
    h("div", { class: "toolbar" },
      tabs({ all: "Everyone", subscribers: "Subscribers", quiet: "Quiet for a week", notSetUp: "Setup not finished", test: "Test accounts" }, which, (key) => go("people", { q, show: key })),
      h("span", { class: "end" }, q ? `${plural(data.total, "person", "people")} matching “${q}”` : plural(data.total, "person", "people"))),
    data.people.length
      ? h("div", { class: "stack", style: { gap: "10px" } },
          h("div", { class: "heads" }, h("i"), h("span", {}, "Person"), h("span", {}, "Joined"), h("span", {}, "Messages"), h("span", {}, "Last listened"), h("i")),
          h("div", { class: "rows" }, data.people.map((person) => personRow(person))))
      : empty("Nobody here", q ? "No first name matches that." : "Nobody fits this yet."),
    pager(data, (page) => go("people", { q, show: which, page })));
};

draw["people/one"] = async (show, here) => {
  const person = await api(`people/${here.id}`);
  const profile = person.profile;
  const name = profile?.firstName || "No name yet";
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const credits = h("div", { class: "value" }, n(person.restoreCredits));
  const rated = Object.values(person.feedback).reduce((sum, value) => sum + value, 0);
  const tab = here.query.get("tab") ?? "summary";
  const tabBar = h("div", { class: "toolbar" },
    tabs({ summary: "Summary", answers: "Setup answers", daily: "Daily feedback", messages: "Messages", writer: "AI source data" }, tab, (key) => go(`people/${person.id}`, { tab: key === "summary" ? "" : key })),
    tab !== "summary" && h("span", { class: "end" }, "Private. Opening this is noted in the server log."));
  const head = h("section", { class: "card who" },
    h("div", { class: "face" }, (profile?.firstName || "?").slice(0, 1).toUpperCase()),
    h("div", {}, h("h2", {}, name), h("p", {}, [profile?.goal ?? "Has not finished setup", profile?.timeZone].filter(Boolean).join(" · "))),
    h("div", { class: "end" }, person.test && h("span", { class: "tag" }, "Test account"), h("span", { class: "tag" }, plans[person.plan.state].say), planChip(person.plan.state)));
  if (tab !== "summary") return show(head, tabBar, ...privateTab(tab, await api(`people/${person.id}/private`), person));

  const inTheirZone = (value) => new Intl.DateTimeFormat("en", { timeZone: profile?.timeZone ?? "UTC", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
  const spent = (kind, field) => person.usage.filter((row) => kind.includes(row.kind)).reduce((sum, row) => sum + row[field], 0);

  const give = h("button", { class: "pill quiet small", onclick: async () => {
    give.disabled = true;
    try {
      const result = await api(`people/${person.id}/credits`, { method: "POST", body: { add: 1 } });
      credits.textContent = n(result.restoreCredits);
      toast("One streak restore added.");
    } catch (error) {
      toast(error.message === "too_many_credits" ? "They already have 20 waiting." : "That did not work. Try again.");
    }
    give.disabled = false;
  } }, icon("plus", 17), "Give a streak restore");

  const remove = h("button", { class: "pill danger small", onclick: () => confirmDelete(person.id, name) }, icon("trash", 17), "Delete account");

  show(
    head,
    tabBar,
    h("div", { class: "grid four" },
      tile({ label: "Streak", glyph: "bolt", value: n(person.numbers.streak), small: person.numbers.streak === 1 ? "day" : "days", note: "Days in a row with a message heard" }),
      tile({ label: "Messages heard", glyph: "ear", value: n(person.numbers.heard), small: `of ${n(person.numbers.messages)}`, part: person.numbers.heard, whole: person.numbers.messages }),
      tile({ label: "Days they did it", glyph: "check", value: n(person.numbers.daysDone), small: `of ${n(person.numbers.checkIns)} check-ins`, part: person.numbers.daysDone, whole: person.numbers.checkIns, tone: "green" }),
      h("section", { class: "card tile" }, h("div", { class: "label" }, "Streak restores waiting", h("span", { class: "bubble" }, icon("refresh", 17))), credits,
        h("div", { class: "note" }, `${n(person.restoresUsed)} used so far`))),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        card("Last four weeks", "Their own days",
          bars(person.activity, { whole: (day) => day.written, part: (day) => day.heard, wholeName: "written", partName: "heard", height: 170,
            mark: (day, x, y) => day.didIt === null ? null : s("circle", { cx: x, cy: y - 3, r: 3, fill: day.didIt ? "#141413" : "none", stroke: day.didIt ? "none" : "#85857f", "stroke-width": 1.3 }) }),
          h("div", { class: "key" },
            h("span", {}, h("i", { class: "line", style: { "--c": "var(--accent)" } }), "Heard"), h("span", {}, h("i", { class: "line", style: { "--c": "var(--track)" } }), "Written"),
            h("span", {}, h("i", {}), "Said they did it"), h("span", {}, h("i", { class: "hollow" }), "Said they did not"))),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Latest messages"), h("a", { class: "end", href: `#/people/${person.id}?tab=messages` }, "Read them")),
          person.recent.length ? h("div", { class: "rows" }, person.recent.map((message) => messageRow(message, false))) : empty("No messages yet", "The first one is written at the end of setup."))),
      h("div", { class: "stack" },
        card("Their setup", null, profile
          ? h("dl", { class: "facts" },
              h("dt", {}, "Messages arrive at"), h("dd", {}, person.schedule.times.join(", ")),
              h("dt", {}, "Next message"), h("dd", {}, `${inTheirZone(person.schedule.next)}, their time`),
              h("dt", {}, "Their time now"), h("dd", {}, person.schedule.now),
              h("dt", {}, "Time they set aside"), h("dd", {}, person.schedule.theirTime ?? "Not given"),
              h("dt", {}, "Their days"), h("dd", {}, profile.days.length ? profile.days.map((day) => weekdays[day - 1]).join(", ") : "None"),
              h("dt", {}, "Who speaks"), h("dd", {}, profile.speaker),
              h("dt", {}, "Voice"), h("dd", {}, profile.voice),
              h("dt", {}, "Joined"), h("dd", {}, dateText(person.joined)),
              h("dt", {}, "Devices for alerts"), h("dd", {}, n(person.numbers.devices)))
          : h("p", { class: "hint" }, `Joined ${dateText(person.joined)} and has not finished setup.`)),
        card("Use of the app", null, h("dl", { class: "facts" },
          h("dt", {}, "Last opened"), h("dd", {}, person.seenAt ? ago(person.seenAt) : "Not known yet"),
          h("dt", {}, "App build"), h("dd", {}, person.build ?? "Not known yet"),
          h("dt", {}, "Setup"), h("dd", {}, person.setup.finished ? "Finished" : person.setup.furthest ? `Stopped at “${person.setup.furthest.label}”` : "Not finished"),
          !person.setup.finished && person.setup.furthest && [h("dt", {}, "Screen reached"), h("dd", {}, `${person.setup.furthest.step} of ${person.setup.furthest.of}, ${ago(person.setup.furthest.at).toLowerCase()}`)],
          h("dt", {}, "AI writer calls"), h("dd", {}, n(spent(["write", "check", "follow-up"], "calls"))),
          h("dt", {}, "AI writer tokens"), h("dd", {}, n(spent(["write", "check", "follow-up"], "tokens"))),
          h("dt", {}, "Characters spoken"), h("dd", {}, n(spent(["voice"], "characters"))))),
        card("Subscription", null, h("dl", { class: "facts" },
          h("dt", {}, "Status"), h("dd", {}, plans[person.plan.state].say),
          h("dt", {}, "Product"), h("dd", {}, person.plan.product ? productName(person.plan.product) : "None"),
          h("dt", {}, person.plan.state === "active" ? "Renews" : "Access until"), h("dd", {}, person.plan.expiresAt ? dateText(person.plan.expiresAt) : "No date"),
          h("dt", {}, "Last change"), h("dd", {}, person.plan.updatedAt ? ago(person.plan.updatedAt) : "Never"),
          h("dt", {}, "Paid so far"), h("dd", {}, person.paid.payments || person.paid.refunds ? `${usd(person.paid.usd)} in ${plural(person.paid.payments, "payment")}` : "Nothing recorded"),
          person.paid.refunds > 0 && [h("dt", {}, "Refunds"), h("dd", {}, n(person.paid.refunds))])),
        card("What is stored", null, h("dl", { class: "facts" },
          h("dt", {}, "Voice copy"), h("dd", {}, person.voice.copy ? "Yes" : "No"),
          h("dt", {}, "Agreed to a voice copy"), h("dd", {}, person.voice.consentedAt ? dateText(person.voice.consentedAt) : "No"),
          h("dt", {}, "Recording transcript"), h("dd", {}, person.voice.transcript ? "Kept" : "None"),
          h("dt", {}, "Daily answers"), h("dd", {}, n(person.numbers.notes)),
          h("dt", {}, "Favourites"), h("dd", {}, n(person.numbers.favourites)),
          h("dt", {}, "Ratings"), h("dd", {}, rated ? `${n(person.feedback.helpful)} of ${n(rated)} helped` : "None")),
          h("p", { class: "hint", style: { marginTop: "14px" } }, "Their answers, daily feedback, message text and what the AI is given are in the tabs above.")),
        card("Actions", null, h("div", { class: "actions" }, give, remove),
          h("p", { class: "hint", style: { marginTop: "14px" } }, "Deleting removes their voice copy, messages, answers and profile for good, as Delete account does in the app.")))));
};

const moods = { good: "Good", steady: "Steady", tired: "Tired", low: "Low", overwhelmed: "Overwhelmed" };
const feelings = { strong: "Strong", good: "Good", okay: "Okay", tired: "Tired", rough: "Rough" };
const obstacles = { nothing: "Nothing in the way", time: "Time", energy: "Energy", motivation: "Motivation", soreness: "Soreness", life: "Life" };
const longDay = (day) => dayText(day, { weekday: "short", month: "short", day: "numeric" });
const said2 = (title, text) => h("div", { class: "said" }, h("small", {}, title), h("p", {}, text));

/** The tabs of a person's page that show their own words. */
function privateTab(tab, data, person) {
  if (tab === "answers") {
    const own = data.ownWords;
    return [h("div", { class: "grid cols" },
      h("section", { class: "plain" },
        h("header", {}, h("h2", {}, "What they answered in setup"), h("span", { class: "end" }, plural(data.answers.length, "answer"))),
        data.answers.length
          ? h("div", { class: "notes" }, data.answers.map((item) => said2(item.question, item.answer)))
          : empty("No answers yet", person.setup.finished ? "They skipped every question." : "Answers arrive when setup is finished. Until then they stay on the phone.")),
      h("div", { class: "stack" },
        card("In their own words", null, own && (own.goal || own.reasons.length || own.stoppedBefore || own.askedBack.length)
          ? h("div", { class: "notes inside" },
              own.goal && said2("Their goal", own.goal),
              own.reasons.length > 0 && h("div", { class: "said" }, h("small", {}, "Why it matters, most important first"), h("ol", {}, own.reasons.map((reason) => h("li", {}, reason)))),
              own.stoppedBefore && said2("What stopped them before", own.stoppedBefore),
              own.askedBack.map((item) => said2(`The AI asked: ${item.question}`, item.answer)))
          : h("p", { class: "hint" }, "Nothing typed.")),
        data.speaker && card("Who speaks to them", null, h("dl", { class: "facts wrap" },
          h("dt", {}, "Name"), h("dd", {}, data.speaker.name || "Not given"),
          h("dt", {}, "Who they are"), h("dd", {}, data.speaker.relation || "Not given"),
          h("dt", {}, "Calls them"), h("dd", {}, data.speaker.callsThem || "Not given"),
          h("dt", {}, "How they talk"), h("dd", {}, data.speaker.howTheyTalk || "Not given"),
          h("dt", {}, "Things they say"), h("dd", {}, data.speaker.sayings || "Not given"),
          h("dt", {}, "A shared moment"), h("dd", {}, data.speaker.moment || "Not given"))),
        card("What they said in their recording", null, data.recording ? h("p", { class: "long" }, data.recording) : h("p", { class: "hint" }, "No transcript is kept."))))];
  }
  if (tab === "daily") {
    return [h("div", { class: "grid cols" },
      h("section", { class: "plain" },
        h("header", {}, h("h2", {}, "How are you really doing?"), h("span", { class: "end" }, plural(data.notes.length, "answer"))),
        data.notes.length
          ? h("div", { class: "notes" }, data.notes.map((note) => h("div", { class: "said" },
              h("small", {}, longDay(note.day), note.mood && h("span", { class: "tag hot" }, moods[note.mood] ?? note.mood)),
              h("p", {}, note.text || "No words, only how they felt."))))
          : empty("No daily answers yet", "They show up when the person answers the daily card.")),
      h("div", { class: "stack" },
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Check-ins"), h("span", { class: "end" }, plural(data.checkIns.length, "day"))),
          data.checkIns.length
            ? h("div", { class: "rows" }, data.checkIns.map((row) => h("div", { class: "row" },
                h("span", { class: "dot", style: { "--c": row.didIt ? "var(--green)" : "var(--ink-faint)" } }, icon(row.didIt ? "check" : "moon", 22)),
                h("span", { class: "what" }, h("b", {}, longDay(row.day)), h("span", {}, [row.feeling && `Felt ${(feelings[row.feeling] ?? row.feeling).toLowerCase()}`, row.obstacle && `In the way: ${(obstacles[row.obstacle] ?? row.obstacle).toLowerCase()}`].filter(Boolean).join(" · ") || "Nothing more said")),
                chip(row.didIt ? "Did it" : "Did not", row.didIt ? "var(--green)" : "var(--ink-faint)", row.didIt ? "#12714b" : "var(--ink-soft)"))))
            : empty("No check-ins yet", "They show up when the person says whether they did it.")),
        card("What their days have shown", "The app tells them this too", data.noticed.length
          ? h("ul", { class: "long" }, data.noticed.map((line) => h("li", {}, line)))
          : h("p", { class: "hint" }, "Not enough days yet."))))];
  }
  if (tab === "messages") {
    return [h("section", { class: "plain" },
      h("header", {}, h("h2", {}, "What they were sent"), h("span", { class: "end" }, data.messages.length >= 40 ? "Newest 40" : plural(data.messages.length, "message"))),
      data.messages.length
        ? h("div", { class: "notes" }, data.messages.map((message) => {
            const kind = kinds[message.situation] ?? { label: message.situation };
            const rating = message.feedback && said[message.feedback];
            return h("div", { class: "said" },
              h("small", {}, `${longDay(message.day)} · ${kind.label}`,
                message.approach && h("span", { class: "tag" }, approachNames[message.approach] ?? message.approach),
                message.writtenBy === "library" && h("span", { class: "tag hot" }, "Built-in script"),
                h("span", { class: "tag" }, message.heard ? "Heard" : "Not heard"),
                message.favourite && h("span", { class: "tag" }, "Favourite"),
                rating && h("span", { class: "tag hot" }, `Rated: ${rating.label.toLowerCase()}`)),
              h("p", {}, message.script),
              message.theme && h("div", { class: "hint" }, `Main idea: ${message.theme}`));
          }))
        : empty("No messages yet", "The first one is written at the end of setup."))];
  }
  return [h("div", { class: "grid cols" },
    card("What the AI writer is given for their next message", data.writer ? `Today counts as: ${(kinds[data.writer.situation]?.label ?? data.writer.situation).toLowerCase()}` : null,
      data.writer ? h("pre", { class: "source" }, JSON.stringify(data.writer.brief, null, 2)) : h("p", { class: "hint" }, "Nothing until setup is finished.")),
    h("div", { class: "stack" },
      card("How to read this", null, h("p", { class: "hint" }, "This is the whole of what the writer knows about this person, built fresh before each message from their answers, daily feedback, check-ins and ratings. The rules it follows are on the AI writer screen.")),
      card("What their days have shown", null, data.noticed.length ? h("ul", { class: "long" }, data.noticed.map((line) => h("li", {}, line))) : h("p", { class: "hint" }, "Not enough days yet."))))];
}

function confirmDelete(id, name) {
  const field = h("input", { placeholder: "Type DELETE", "aria-label": "Type DELETE to confirm", autocomplete: "off" });
  const yes = h("button", { class: "pill danger small", disabled: true }, "Delete for good");
  const box = h("dialog", {},
    h("h2", {}, `Delete ${name === "No name yet" ? "this account" : `${name}'s account`}?`),
    h("p", {}, "Their voice copy, messages, audio, check-ins, daily answers and profile are removed straight away. This cannot be undone."),
    field,
    h("div", { class: "actions" }, h("button", { class: "pill quiet small", onclick: () => box.close() }, "Keep it"), yes));
  field.addEventListener("input", () => (yes.disabled = field.value.trim() !== "DELETE"));
  yes.addEventListener("click", async () => {
    yes.disabled = true;
    try {
      await api(`people/${id}`, { method: "DELETE" });
      box.close();
      toast("The account was deleted.");
      go("people");
    } catch (error) {
      box.close();
      toast(error.message === "voice_removal_failed" ? "The voice copy could not be removed, so nothing was deleted. Try again." : "That did not work. Try again.");
    }
  });
  box.addEventListener("close", () => box.remove());
  document.body.append(box);
  box.showModal();
}

// MARK: Messages

function messageRow(message, withPerson = true) {
  const kind = kinds[message.situation] ?? { label: message.situation, icon: "message", colour: "var(--ink)" };
  const rating = message.feedback && said[message.feedback];
  const details = [dayText(message.day, { weekday: "short", month: "short", day: "numeric" }), message.approach && approachNames[message.approach]].filter(Boolean).join(" · ");
  return h(withPerson ? "a" : "div", { class: "row", href: withPerson ? `#/people/${message.person.id}` : undefined },
    h("span", { class: "dot", style: { "--c": kind.colour } }, icon(kind.icon, 22)),
    h("span", { class: "what" }, h("b", {}, withPerson ? message.person.firstName || "No name yet" : kind.label), h("span", {}, withPerson ? `${kind.label} · ${details}` : details)),
    h("span", { class: "tags", style: { marginTop: 0 } },
      message.writtenBy === "library" && h("span", { class: "tag hot" }, "Built-in script"),
      message.favourite && h("span", { class: "tag" }, "Favourite")),
    rating ? chip(rating.label, rating.colour, rating.text) : message.heard ? chip("Heard", "var(--ink)", "var(--ink)") : chip("Waiting", "var(--ink-faint)", "var(--ink-soft)"));
}

draw.messages = async (show, here) => {
  const which = here.query.get("show") ?? "all";
  const data = await api(`messages?${new URLSearchParams({ show: which, page: here.query.get("page") ?? "1" })}`);
  const sent = data.situations.reduce((sum, row) => sum + row.sent, 0);
  const heard = data.situations.reduce((sum, row) => sum + row.heard, 0);
  const rated = Object.values(data.feedback).reduce((sum, value) => sum + value, 0);
  const made = data.writers.ai + data.writers.library;
  const topKind = Math.max(1, ...data.situations.map((row) => row.sent));
  show(
    h("div", { class: "grid four" },
      tile({ label: "Written, last 30 days", glyph: "pen", value: n(sent), note: `${n(data.writers.ai)} by the AI writer` }),
      tile({ label: "Heard", glyph: "ear", value: `${share(heard, sent)}%`, part: heard, whole: sent, note: `${n(heard)} of ${n(sent)}` }),
      tile({ label: "Rated as helping", glyph: "heart", value: rated ? `${share(data.feedback.helpful, rated)}%` : "None yet", part: data.feedback.helpful, whole: rated, tone: "green", note: `${n(rated)} rated` }),
      tile({ label: "From built-in scripts", glyph: "alert", value: `${share(data.writers.library, made)}%`, part: data.writers.library, whole: made, tone: "ink", note: "Used when the writer fails or is off" })),
    h("div", { class: "toolbar" },
      tabs({ all: "All", notRight: "Did not fit", helpful: "Helped", tooHarsh: "Too harsh", tooGeneric: "Too general", library: "Built-in script", extra: "Asked for", waiting: "Not heard" }, which, (key) => go("messages", { show: key })),
      h("span", { class: "end" }, plural(data.total, "message"))),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        data.messages.length ? h("div", { class: "rows" }, data.messages.map((message) => messageRow(message))) : empty("Nothing here", "No message fits this."),
        pager(data, (page) => go("messages", { show: which, page }))),
      h("div", { class: "stack" },
        card("Which approach lands", "Last 30 days",
          data.approaches.length
            ? h("div", { class: "lines" }, data.approaches.map((row) => {
                const judged = row.helpful + row.notRight;
                return h("div", { class: "line" },
                  h("div", { class: "name" }, approachNames[row.approach] ?? row.approach, h("span", {}, `${n(row.sent)} sent`), h("b", {}, `${share(row.heard, row.sent)}% heard`)),
                  bar(row.heard, row.sent),
                  h("div", { class: "hint", style: { marginTop: "5px" } }, judged ? `${n(row.helpful)} helped, ${n(row.notRight)} did not fit` : "Not rated yet"));
              }))
            : h("p", { class: "hint" }, "Nothing written in the last 30 days.")),
        card("What kind of day it was", "Last 30 days",
          data.situations.length
            ? h("div", { class: "lines" }, data.situations.map((row) => line(kinds[row.situation]?.label ?? row.situation, row.sent, topKind, undefined, "ink")))
            : h("p", { class: "hint" }, "Nothing written in the last 30 days.")),
        card("What people said", "Last 30 days",
          rated ? h("div", { class: "lines" }, Object.entries(said).map(([key, item]) => line(item.label, data.feedback[key], rated))) : h("p", { class: "hint" }, "Nobody has rated a message yet.")))));
};

// MARK: Subscriptions

draw.plans = async (show) => {
  const [data, money] = await Promise.all([api("plans"), api("revenue")]);
  const paying = data.counts.active + data.counts.ending;
  const events = data.events.reduce((sum, day) => sum + day.count, 0);
  const change = money.recent - money.previous;
  const paymentNames = { INITIAL_PURCHASE: "First payment", RENEWAL: "Renewal", NON_RENEWING_PURCHASE: "One-time purchase", REFUND: "Refund" };
  show(
    !data.connected && h("div", { class: "banner" }, icon("alert"), h("span", {}, "The server is not receiving subscription changes yet. Set ", h("code", {}, "REVENUECAT_WEBHOOK_SECRET"), " and point RevenueCat's webhook at ", h("code", {}, "/webhooks/subscription"), ".")),
    h("div", { class: "grid four" },
      tile({ label: "Revenue, last 30 days", glyph: "coin", value: usd(money.recent), note: "Before the store's cut", end: `${change >= 0 ? "+" : "−"}${usd(Math.abs(change))} vs before` }),
      tile({ label: "Payments, last 30 days", glyph: "card", value: n(money.payments), note: money.payments ? `${usd(money.recent / money.payments)} on average` : "None yet" }),
      tile({ label: "Refunds, last 30 days", glyph: "refresh", value: usd(Math.abs(money.refunds)), note: "Already taken off the revenue" }),
      tile({ label: "Revenue, all recorded", glyph: "spark", value: usd(money.allTime), note: money.since ? `Since ${dateText(money.since)}` : "Nothing recorded yet" })),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        card("Revenue each day", "US dollars, last 30 days",
          money.days.some((day) => day.usd !== 0)
            ? columns(money.days, (day) => Math.max(0, day.usd), "dollars", { colour: "var(--accent)", format: usd })
            : h("p", { class: "hint" }, "No payment has been recorded yet. Payments are counted from the moment RevenueCat's webhook reaches this server, so earlier ones are only in RevenueCat.")),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Latest payments"), h("span", { class: "end" }, money.sandbox ? `${plural(money.sandbox, "test payment")} left out` : "Real payments only")),
          money.latest.length
            ? h("div", { class: "rows" }, money.latest.map((row) => h(row.person ? "a" : "div", { class: "row", href: row.person ? `#/people/${row.person.id}` : undefined },
                h("span", { class: "dot soft", style: { "--c": row.usd < 0 ? "var(--rose)" : "var(--green)" } }, icon(row.usd < 0 ? "refresh" : "coin", 22)),
                h("span", { class: "what" }, h("b", {}, row.person ? row.person.firstName || "No name yet" : "Account deleted"), h("span", {}, `${paymentNames[row.kind] ?? row.kind} · ${productName(row.product)}`)),
                h("span", { class: "cell wide-only" }, h("b", {}, ago(row.at)), dateText(row.at)),
                h("span", { class: "cell", style: { textAlign: "right" } }, h("b", {}, usd(row.usd)), row.currency && row.currency !== "USD" ? `paid in ${row.currency}` : "USD"))))
            : empty("No payments yet", "They show up here when RevenueCat reports a purchase or a renewal."))),
      h("div", { class: "stack" },
        card("By product", "Last 30 days",
          money.products.length ? h("div", { class: "lines" }, money.products.map((row) => line(`${productName(row.product)} · ${plural(row.payments, "payment")}`, Math.max(0, row.usd), Math.max(1, ...money.products.map((item) => item.usd)), usd(row.usd), ""))) : h("p", { class: "hint" }, "Nothing in the last 30 days.")),
        card("Who has paid the most", "All recorded payments",
          money.payers.length ? h("div", { class: "lines" }, money.payers.map((row) => h("a", { class: "line", href: `#/people/${row.person.id}` },
            h("div", { class: "name" }, row.person.firstName || "No name yet", h("span", {}, plural(row.payments, "payment")), h("b", {}, usd(row.usd))), bar(row.usd, money.payers[0].usd)))) : h("p", { class: "hint" }, "Nobody yet.")))),
    h("section", { class: "plain" }, h("header", {}, h("h2", {}, "Subscriptions"), h("span", { class: "end" }, "Where each one stands now"))),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        h("div", { class: "grid four" },
          tile({ label: "Subscribed", value: n(data.counts.active), part: data.counts.active, whole: data.people, tone: "green" }),
          tile({ label: "Ending", value: n(data.counts.ending), part: data.counts.ending, whole: data.people, note: "Cancelled, still paid up" }),
          tile({ label: "Ended", value: n(data.counts.expired), part: data.counts.expired, whole: data.people, tone: "ink" }),
          tile({ label: "Free", value: n(data.counts.none), part: data.counts.none, whole: data.people, tone: "ink", note: "Never subscribed" })),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Latest changes"), h("span", { class: "end" }, data.rows.length >= 200 ? "Newest 200" : plural(data.rows.length, "person", "people"))),
          data.rows.length
            ? h("div", { class: "rows" }, data.rows.map((row) => h("a", { class: "row", href: `#/people/${row.person.id}` },
                h("span", { class: "dot soft", style: { "--c": plans[row.state].colour } }, icon("card", 22)),
                h("span", { class: "what" }, h("b", {}, row.person.firstName || "No name yet"), h("span", {}, productName(row.product))),
                h("span", { class: "cell" }, h("b", {}, row.expiresAt ? dateText(row.expiresAt) : "No date"), row.state === "active" ? "renews" : "access until"),
                h("span", { class: "cell wide-only" }, h("b", {}, ago(row.updatedAt)), "last change"),
                planChip(row.state))))
            : empty("No subscriptions yet", "They show up here when RevenueCat reports a purchase."))),
      h("div", { class: "stack" },
        h("section", { class: "card" }, h("div", { class: "gauge" }, gauge(data.people ? paying / data.people : 0, `${share(paying, data.people)}%`),
          h("p", {}, `${n(paying)} of ${plural(data.people, "person", "people")} subscribe`))),
        card("By product", "People with access now",
          data.products.length ? h("div", { class: "lines" }, data.products.map((row) => line(productName(row.product), row.count, paying, undefined, "green"))) : h("p", { class: "hint" }, "Nobody is subscribed yet.")),
        card("Updates from RevenueCat", `${n(events)} in the last 30 days`, columns(data.events, (day) => day.count, "updates", { height: 170, width: 400 })),
        card("Streak restores", null, h("dl", { class: "facts" },
          h("dt", {}, "Waiting to be used"), h("dd", {}, n(data.restores.waiting)),
          h("dt", {}, "Used so far"), h("dd", {}, n(data.restores.used)),
          h("dt", {}, "Daily messages need a subscription"), h("dd", {}, data.required ? "Yes" : "No"))))));
};

// MARK: Voices

draw.voices = async (show) => {
  const data = await api("voices");
  const top = Math.max(1, ...data.ready.map((voice) => voice.picked));
  const megabytes = data.audio.bytes / 1_048_576;
  show(
    !data.configured && h("div", { class: "banner" }, icon("alert"), h("span", {}, "No voice key is set, so messages can be read but not played. Set ", h("code", {}, "ELEVENLABS_API_KEY"), ".")),
    h("div", { class: "grid four" },
      tile({ label: "Hear their own voice", glyph: "voice", value: n(data.ownVoice), part: data.ownVoice, whole: data.setUp, note: `${share(data.ownVoice, data.setUp)}% of those set up` }),
      tile({ label: "Hear someone they love", glyph: "heart", value: n(data.someone), part: data.someone, whole: data.setUp, tone: "blue", note: `${share(data.someone, data.setUp)}% of those set up` }),
      tile({ label: "Voice copies kept", glyph: "person", value: n(data.copies), note: `${n(data.consents)} agreed · ${n(data.transcripts)} transcripts kept` }),
      tile({ label: "Audio kept", glyph: "ear", value: megabytes >= 100 || megabytes === 0 ? n(Math.round(megabytes)) : megabytes.toFixed(1), small: "MB", note: plural(data.audio.files, "recording") })),
    h("div", { class: "grid cols" },
      h("section", { class: "plain" },
        h("header", {}, h("h2", {}, "The ten voices"), h("span", { class: "end" }, "People who picked each one")),
        h("div", { class: "rows" }, data.ready.map((voice) => h("div", { class: "row" },
          h("span", { class: "dot soft", style: { "--c": voice.detail.startsWith("Woman") ? "var(--rose)" : "var(--blue)" } }, voice.name.slice(0, 1)),
          h("span", { class: "what" }, h("b", {}, voice.name, voice.id === data.standard && h("span", { class: "tag hot" }, "Standard")), h("span", {}, voice.detail)),
          h("span", { class: "cell meter" }, h("b", {}, plural(voice.picked, "person", "people")), bar(voice.picked, top)))))),
      h("div", { class: "stack" },
        card("How it is set", null, h("dl", { class: "facts" },
          h("dt", {}, "Voice service"), h("dd", {}, data.configured ? "Connected" : "Not set up"),
          h("dt", {}, "Model"), h("dd", {}, data.model),
          h("dt", {}, "Speaks when none is picked"), h("dd", {}, data.ready.find((voice) => voice.id === data.standard)?.name ?? "Caleb"),
          h("dt", {}, "Recordings waiting to be copied"), h("dd", {}, n(data.recordingsWaiting)))),
        card("About voice copies", null, h("p", { class: "hint" }, "A copy is made only for adults who record themselves in the app and agree. The recording is deleted once the copy exists. Deleting an account here removes the copy from ElevenLabs too.")))));
};

// MARK: Setup questions

draw.setup = async (show) => {
  const data = await api("setup");
  const topGoal = Math.max(1, ...data.goals.map((goal) => goal.count));
  const kindsOf = { choice: "Pick", text: "Write", screen: "App screen" };
  show(
    h("div", { class: "grid three" },
      tile({ label: "Questions", glyph: "list", value: n(data.questions.length), note: `Version ${data.version} of the list` }),
      tile({ label: "Goals to choose from", glyph: "spark", value: n(data.goals.length - 1), note: "Plus a goal of their own" }),
      tile({ label: "Speech lessons", glyph: "bolt", value: n(data.lessons), note: "Used by the message writer" })),
    h("div", { class: "grid cols" },
      h("section", { class: "plain" },
        h("header", {}, h("h2", {}, "What the app asks"), h("span", { class: "end" }, `Answered by, of ${n(data.setUp)} set up`)),
        h("div", { class: "rows" }, data.questions.map((question, index) => h("div", { class: "row" },
          h("span", { class: "dot soft", style: { "--c": question.kind === "screen" ? "var(--ink-soft)" : question.kind === "text" ? "var(--violet)" : "var(--accent-deep)" } }, index + 1),
          h("span", { class: "what" }, h("b", {}, question.title || question.label || `The ${question.id} screen`),
            h("span", { class: "tags" },
              h("span", { class: "tag" }, question.kind === "choice" && question.options ? `Pick ${question.pick > 1 ? `up to ${question.pick}` : "one"} of ${question.options}` : kindsOf[question.kind]),
              question.optional && h("span", { class: "tag" }, "Can be skipped"),
              question.conditional && h("span", { class: "tag" }, "Shown to some"),
              question.followUp && h("span", { class: "tag hot" }, "AI asks back"),
              question.later && h("span", { class: "tag" }, "Only in Settings"))),
          question.answered === null
            ? h("span", { class: "cell meter hint" }, "Built into the app")
            : h("span", { class: "cell meter" }, h("b", {}, `${share(question.answered, data.setUp)}%`), bar(question.answered, data.setUp)))))),
      h("div", { class: "stack" },
        card("Goals people chose", `${n(data.setUp)} set up`, h("div", { class: "lines" },
          [...data.goals].sort((a, b) => b.count - a.count).map((goal) => line(goal.title, goal.count, topGoal, undefined, "")))),
        card("Changing the questions", null, h("p", { class: "hint" }, "Questions and goals live in server/src/onboarding.json. Change that file and deploy: the app picks up the new list with no app update. The answers people give are never shown here, only how many answered.")))));
};

// MARK: Where people stop

draw.journey = async (show, here) => {
  const range = here.query.get("days") ?? "30";
  const data = await api(`journey?days=${range}`);
  const first = data.stages[0].count;
  const worst = [...data.steps].filter((step) => step.stopped > 0).sort((a, b) => b.stopped - a.stopped).slice(0, 5);
  show(
    h("div", { class: "toolbar" },
      tabs({ 7: "Joined in the last 7 days", 30: "Last 30 days", 90: "Last 90 days", all: "Everyone" }, range, (key) => go("journey", { days: key })),
      h("span", { class: "end" }, plural(first, "account"))),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        card("From a new account to a subscription", "How many people got to each point",
          first
            ? h("div", { class: "lines" }, data.stages.map((stage, index) => {
                const before = index ? data.stages[index - 1].count : stage.count;
                const lost = index > 0 && index < 6 ? before - stage.count : 0;
                return h("div", { class: "line" },
                  h("div", { class: "name" }, stage.name, lost > 0 && h("span", { class: "tag hot" }, `${n(lost)} stopped before this`), h("b", {}, `${n(stage.count)} · ${share(stage.count, first)}%`)),
                  bar(stage.count, first, index === 6 ? "green" : ""));
              }))
            : h("p", { class: "hint" }, "Nobody joined in this time.")),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Screen by screen through setup"), h("span", { class: "end" }, data.reporting ? `${plural(data.reporting, "person", "people")} reported their screens` : "")),
          data.reporting
            ? h("div", { class: "rows" }, data.steps.map((step, index) => h("div", { class: "row" },
                h("span", { class: "dot soft", style: { "--c": step.stopped ? "var(--accent-deep)" : "var(--ink-soft)" } }, index + 1),
                h("span", { class: "what" }, h("b", {}, step.label), h("span", { class: "tags" }, step.some && h("span", { class: "tag" }, "Shown to some"), step.stopped > 0 && h("span", { class: "tag hot" }, `${plural(step.stopped, "person", "people")} stopped here`))),
                h("span", { class: "cell meter" }, h("b", {}, `${n(step.reached)} reached it`), bar(step.reached, data.reporting)))))
            : empty("No screens reported yet", "The app tells the server which setup screen a person reaches from the next version on. People using an older version are counted in the card above only."))),
      h("div", { class: "stack" },
        card("Where setup loses the most people", `${plural(data.unfinished, "person", "people")} started and did not finish`,
          worst.length ? h("div", { class: "lines" }, worst.map((step) => line(step.label, step.stopped, worst[0].stopped, plural(step.stopped, "person", "people")))) : h("p", { class: "hint" }, "Nothing to show yet.")),
        card("How this is counted", null, h("p", { class: "hint" }, "A person stopped at the last setup screen they opened without finishing. Only the screen is recorded, never the answer. The screens before sign-in are known only for people who went on to sign in, so someone who leaves earlier is not seen at all.")))));
};

// MARK: Usage

draw.usage = async (show) => {
  const data = await api("usage");
  const kindNames = { write: "Writing messages", check: "Checking messages", "follow-up": "Questions asked back", voice: "Speaking messages", transcribe: "Writing down recordings", clone: "Making voice copies" };
  const tokens = data.kinds.reduce((sum, row) => sum + row.tokensIn + row.tokensOut, 0);
  const characters = data.kinds.reduce((sum, row) => sum + row.characters, 0);
  const calls = data.kinds.reduce((sum, row) => sum + row.calls, 0);
  const topBuild = Math.max(1, ...data.builds.map((row) => row.count));
  show(
    h("div", { class: "grid four" },
      tile({ label: "Opened the app today", glyph: "people", value: n(data.opened.day), part: data.opened.day, whole: data.opened.month, tone: "blue", note: `${n(data.opened.week)} this week · ${n(data.opened.month)} this month` }),
      tile({ label: "Listened, last 30 days", glyph: "ear", value: n(data.listeners), small: "people", note: `${n(data.heard)} messages heard · ${n(data.notes)} daily answers` }),
      tile({ label: "AI writer tokens, 30 days", glyph: "brain", value: compact(tokens), note: data.models.writer ?? "The writer is off" }),
      tile({ label: "Characters spoken, 30 days", glyph: "voice", value: compact(characters), note: data.models.voice ?? "The voice is off" })),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        card("People listening each day", "Each person's own day, last 30 days", columns(data.days, (day) => day.listeners, "people")),
        card("AI writer tokens each day", "In and out together, last 30 days",
          tokens ? columns(data.days, (day) => day.tokens, "tokens", { colour: "var(--accent)" }) : h("p", { class: "hint" }, "Nothing counted yet. Counting starts with this version of the server.")),
        card("Characters spoken each day", "Sent to the voice service, last 30 days",
          characters ? columns(data.days, (day) => day.characters, "characters", { colour: "var(--blue)" }) : h("p", { class: "hint" }, "Nothing counted yet. Audio that is already saved is not spoken again.")),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Who uses the most"), h("span", { class: "end" }, "Last 30 days")),
          data.people.length
            ? h("div", { class: "rows" }, data.people.map((row) => h("a", { class: "row", href: `#/people/${row.person.id}` },
                h("span", { class: "dot soft", style: { "--c": "var(--accent-deep)" } }, (row.person.firstName || "?").slice(0, 1).toUpperCase()),
                h("span", { class: "what" }, h("b", {}, row.person.firstName || "No name yet"), h("span", {}, `${plural(row.messages, "message")} · ${plural(row.calls, "call")}`)),
                h("span", { class: "cell" }, h("b", {}, compact(row.tokens)), "tokens"),
                h("span", { class: "cell" }, h("b", {}, compact(row.characters)), "characters spoken"))))
            : empty("Nothing counted yet", "People show up here once messages are written and spoken."))),
      h("div", { class: "stack" },
        card("What it was used for", `${n(calls)} calls, last 30 days`,
          data.kinds.length
            ? h("div", { class: "lines" }, data.kinds.map((row) => h("div", { class: "line" },
                h("div", { class: "name" }, kindNames[row.kind] ?? row.kind, h("b", {}, plural(row.calls, "call"))),
                h("div", { class: "hint", style: { marginTop: "3px" } }, row.characters ? `${n(row.characters)} characters` : row.tokensIn + row.tokensOut ? `${n(row.tokensIn)} tokens in · ${n(row.tokensOut)} out` : "Counted by the call")))
            )
            : h("p", { class: "hint" }, "Nothing counted yet.")),
        card("App builds in use", "The build each person last opened",
          h("div", { class: "lines" }, data.builds.map((row) => line(row.build ? `Build ${row.build}` : "Not known yet", row.count, topBuild, plural(row.count, "person", "people"), "ink")))),
        card("About these numbers", null, h("p", { class: "hint" }, "Tokens and characters are what the AI writer and the voice service bill by. To turn them into money, multiply by the prices on your Anthropic and ElevenLabs plans. One person's totals are on their page.")))));
};

// MARK: AI writer

draw.writer = async (show) => {
  const data = await api("writer");
  const text = (title, note, body) => h("details", { class: "card fold" }, h("summary", {}, h("h2", {}, title), h("p", {}, note)), h("p", { class: "long" }, body));
  show(
    !data.enabled && h("div", { class: "banner" }, icon("alert"), h("span", {}, "No Claude key is set, so messages come from the built-in scripts. Set ", h("code", {}, "ANTHROPIC_API_KEY"), ".")),
    h("div", { class: "grid three" },
      tile({ label: "Model", glyph: "brain", value: h("span", { class: "smaller" }, data.model), note: data.enabled ? `Writes every message. ${data.checkModel} checks it.` : "Not in use: no key" }),
      tile({ label: "Speech lessons", glyph: "bolt", value: n(data.lessons.length), note: "Ways of building a message it may borrow" }),
      tile({ label: "Ways to say it", glyph: "spark", value: n(data.approaches.length), note: data.approaches.map((item) => approachNames[item] ?? item).join(", ") })),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        text("The rules the writer follows", "Sent with every message it writes", data.rules),
        text("The rules for the check", `${data.checkModel} reads each message before anyone hears it, taught by the writer's rules and eight examples`, data.checkRules),
        text("The rules for asking back", "Used in setup, when someone types an answer", data.askBackRules),
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "Lessons from speeches and reels"), h("span", { class: "end" }, plural(data.lessons.length, "lesson"))),
          data.lessons.length
            ? h("div", { class: "notes" }, data.lessons.map((lesson) => h("div", { class: "said" },
                h("small", {}, approachNames[lesson.approach] ?? lesson.approach, lesson.situations.map((id) => h("span", { class: "tag" }, kinds[id]?.label ?? id)), lesson.areas.map((area) => h("span", { class: "tag" }, area)), lesson.likes > 0 && h("span", { class: "tag" }, `${compact(lesson.likes)} likes`)),
                h("p", {}, lesson.idea),
                lesson.how && h("div", { class: "hint" }, `How it is built: ${lesson.how}`),
                lesson.whyItLands && h("div", { class: "hint" }, `Why people respond: ${lesson.whyItLands}`),
                lesson.whatPeopleNeed && h("div", { class: "hint" }, `What people need: ${lesson.whatPeopleNeed}`))))
            : empty("No lessons yet", "Save reels in reels/inbox, then run the two commands in the server README to turn them into lessons."))),
      h("div", { class: "stack" },
        card("What each kind of day tells the writer", null, h("div", { class: "notes inside" }, data.situations.map((item) => said2(kinds[item.id]?.label ?? item.id, item.note)))),
        card("One person's data", null, h("p", { class: "hint" }, "To see exactly what the writer is given about someone, open their page under People and choose AI source data.")),
        card("Changing the rules", null, h("p", { class: "hint" }, "The rules live in server/src/writer.ts and the lessons in server/src/lessons.json. They are shown here to read, and change with a deploy.")))));
};

// MARK: App lock

draw.lock = async (show) => {
  const data = await api("lock");
  const lock = data.lock;
  const field = (props) => h("input", { class: "field", ...props });
  const paused = h("input", { type: "checkbox", class: "switch", checked: lock.paused, "aria-label": "Pause the app for everyone" });
  const pausedMessage = h("textarea", { class: "field", rows: 3, maxlength: 240, placeholder: "We're making some changes. Please come back a little later." }, lock.pausedMessage);
  const minimum = field({ type: "number", min: 0, max: 1000000, step: 1, value: lock.minimumBuild, "aria-label": "Oldest build allowed" });
  const updateMessage = h("textarea", { class: "field", rows: 3, maxlength: 240, placeholder: "This version of Morrow me is no longer supported. Update to keep hearing your messages." }, lock.updateMessage);
  const link = field({ type: "url", value: lock.updateUrl, placeholder: "https://apps.apple.com/app/…", "aria-label": "App Store link" });
  const state = lock.paused ? "Paused for everyone" : lock.minimumBuild > 0 ? `Builds below ${lock.minimumBuild} must update` : "Open to everyone";
  const topBuild = Math.max(1, ...data.builds.map((row) => row.count));

  const save = async () => {
    const body = { paused: paused.checked, pausedMessage: pausedMessage.value, minimumBuild: Number(minimum.value) || 0, updateMessage: updateMessage.value, updateUrl: link.value.trim() };
    try {
      await api("lock", { method: "PUT", body });
      toast("Saved. The app picks it up the next time it is opened.");
      frame();
    } catch (error) {
      toast(error.message === "update_link_needed" ? "Add the App Store link first, so people have somewhere to update." : "That could not be saved. Check the link starts with https://");
    }
  };
  const button = h("button", { class: "pill", onclick: () => {
    if (paused.checked && !lock.paused) return confirmAction("Pause the app for everyone?", "Nobody will be able to use Morrow me until you switch this off, paying subscribers included.", "Pause the app", save);
    const raised = (Number(minimum.value) || 0) > lock.minimumBuild;
    if (raised) return confirmAction(`Ask builds below ${Number(minimum.value)} to update?`, "People on an older build will see an update screen and cannot use the app until they update.", "Ask them to update", save);
    save();
  } }, icon("check", 18), "Save");

  show(
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        h("section", { class: "card" },
          h("div", { class: "state" }, state, h("span", { class: `live ${lock.paused || lock.minimumBuild > 0 ? "warn" : ""}` })),
          h("p", {}, "The app asks the server each time it is opened.")),
        card("Pause the app", "For work on the server, or an emergency",
          h("label", { class: "choice" }, paused, h("span", {}, h("b", {}, "Pause the app for everyone"), h("small", {}, "Every build shows a short notice and nothing else."))),
          h("label", { class: "label" }, "What people read while it is paused", pausedMessage)),
        card("Ask old versions to update", "For when an old build no longer works with the server",
          h("label", { class: "label" }, "Oldest build allowed (0 lets every build in)", minimum),
          h("label", { class: "label" }, "What people read", updateMessage),
          h("label", { class: "label" }, "App Store link for the Update button", link)),
        h("div", { class: "actions" }, button)),
      h("div", { class: "stack" },
        card("Builds in use", "The build each person last opened",
          h("div", { class: "lines" }, data.builds.map((row) => h("div", { class: "line" },
            h("div", { class: "name" }, row.build ? `Build ${row.build}` : "Not known yet", row.locked && h("span", { class: "tag hot" }, "Must update"), h("b", {}, plural(row.count, "person", "people"))), bar(row.count, topBuild, "ink"))))),
        card("Good to know", null, h("div", { class: "lines" },
          h("p", { class: "hint" }, "Only builds that include this check obey it. Builds released before it keep working whatever is set here."),
          h("p", { class: "hint" }, "The build is the number after the version in Xcode and TestFlight, for example 7 in 1.0 (7)."),
          h("p", { class: "hint" }, "If the app cannot reach the server, it opens as usual. A pause never locks people out because of a bad connection."))))));
};

// MARK: Waitlist

draw.waitlist = async (show, here) => {
  const data = await api(`waitlist?${new URLSearchParams({ page: here.query.get("page") ?? "1" })}`);
  const busiest = Math.max(1, ...data.days.map((day) => day.count));
  const remove = (email) => confirmAction(`Take ${email} off the list?`, "The address is deleted. They will not be told when the app is out.", "Take off the list", async () => {
    try {
      await api("waitlist", { method: "DELETE", body: { email } });
      toast("Taken off the list");
    } catch (error) {
      if (error.message === "signed_out") return;
      toast(error.status === 404 ? "That address was already gone" : "Could not take it off. Try again.");
    }
    frame();
  });
  show(
    h("div", { class: "grid three" },
      tile({ label: "On the list", value: n(data.total), glyph: "mail", note: "Email addresses left on the website" }),
      tile({ label: "Last 7 days", value: n(data.week), glyph: "plus", part: data.week, whole: data.total, note: "Of everyone on the list", end: `${share(data.week, data.total)}%` }),
      tile({ label: "Today", value: n(data.today), glyph: "sun", note: "Since midnight, UTC" })),
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        h("div", { class: "toolbar" },
          h("span", {}, plural(data.total, "address", "addresses")),
          data.total > 0 && h("a", { class: "pill quiet small end", href: "/admin/api/waitlist.csv", download: "" }, icon("down", 18), "Download the list")),
        data.people.length
          ? h("div", { class: "rows" }, data.people.map((person) => h("div", { class: "row" },
              h("span", { class: "dot soft", style: { "--c": "var(--accent-deep)" } }, icon("mail", 22)),
              h("span", { class: "what" }, h("b", {}, person.email), h("span", {}, `Joined ${dateText(person.joinedAt)}`)),
              h("span", { class: "cell", style: { width: "auto", textAlign: "right" } }, ago(person.joinedAt)),
              h("button", { class: "round", "aria-label": `Take ${person.email} off the list`, title: "Take off the list", onclick: () => remove(person.email) }, icon("trash", 18)))))
          : empty("Nobody yet", "Addresses appear here when people join on morrowme.space."),
        pager(data, (page) => go("waitlist", { page }))),
      h("div", { class: "stack" },
        card("Joined each day", "Last 14 days, UTC",
          h("div", { class: "lines" }, data.days.slice().reverse().map((day) => line(dayText(day.day), day.count, busiest)))),
        card("Good to know", null, h("div", { class: "lines" },
          h("p", { class: "hint" }, "Only the address and the time are kept. The website says each person gets one email, when the app is on the App Store."),
          h("p", { class: "hint" }, "The server sends no email. Download the list and write to people from your own mail program, with the addresses in Bcc."),
          h("p", { class: "hint" }, "If someone asks to be removed, use the bin beside their address."))))));
};

function confirmAction(title, text, yesLabel, run) {
  const box = h("dialog", {}, h("h2", {}, title), h("p", {}, text),
    h("div", { class: "actions" }, h("button", { class: "pill quiet small", onclick: () => box.close() }, "Cancel"),
      h("button", { class: "pill danger small", onclick: () => { box.close(); run(); } }, yesLabel)));
  box.addEventListener("close", () => box.remove());
  document.body.append(box);
  box.showModal();
}

// MARK: System

draw.system = async (show) => {
  const data = await api("system");
  const up = Math.max(0, (new Date(data.now) - new Date(data.startedAt)) / 3_600_000);
  const tableNames = { users: "Accounts", profiles: "Profiles", messages: "Messages", checkins: "Check-ins", notes: "Daily answers", subscriptions: "Subscriptions", voices: "Voice records", audio: "Audio files", devices: "Devices for alerts", streak_restores: "Restored days", webhook_events: "Subscription updates" };
  const kindNames = { "follow-up": "Questions asked back", note: "Daily answers", rewrite: "Messages rewritten", speaker: "Speaker changed" };
  const tones = ["#ff5a16", "#2b7fd0", "#178a5c", "#8a63d2"];
  const used = data.usage.days.some((day) => day.counts.some((count) => count > 0));
  show(
    h("div", { class: "grid cols" },
      h("div", { class: "stack" },
        h("section", { class: "plain" },
          h("header", {}, h("h2", {}, "What is connected"), h("span", { class: "end" }, data.production ? "Production" : "Not in production mode")),
          h("div", { class: "rows" }, data.checks.map((check) => h("div", { class: "row" },
            h("span", { class: "dot", style: { "--c": check.ok ? "var(--green)" : "var(--accent)" } }, icon(check.ok ? "check" : "alert", 22)),
            h("span", { class: "what" }, h("b", {}, check.name), h("span", {}, check.ok ? check.on : check.off)),
            !check.ok && h("span", { class: "tag" }, h("code", {}, check.setting)),
            chip(check.ok ? "On" : "Off", check.ok ? "var(--green)" : "var(--accent)", check.ok ? "#12714b" : "var(--accent-deep)"))))),
        card("AI calls people can trigger", "Each has a daily limit per person, last 14 days",
          used ? stacked(data.usage, kindNames, tones) : h("p", { class: "hint" }, "None in the last 14 days.")),
        card("Not built yet", null, h("div", { class: "lines" }, data.notBuilt.map((text) => h("p", { class: "hint" }, text))))),
      h("div", { class: "stack" },
        card("Server", null, h("dl", { class: "facts" },
          h("dt", {}, "Running for"), h("dd", {}, up < 1 ? `${Math.round(up * 60)} min` : up < 48 ? `${up.toFixed(1)} h` : plural(Math.round(up / 24), "day")),
          h("dt", {}, "Started"), h("dd", {}, dateText(data.startedAt)),
          h("dt", {}, "Node"), h("dd", {}, data.node),
          data.switches.flatMap((item) => [h("dt", {}, item.name), h("dd", {}, item.on ? "On" : "Off")]))),
        card("What is stored", "Rows in the database", h("dl", { class: "facts" },
          data.tables.flatMap((table) => [h("dt", {}, tableNames[table.name] ?? table.name), h("dd", {}, n(table.rows))]))))));
};

/** Columns split by kind, with a gap between the parts and a key underneath. */
function stacked(usage, names, tones) {
  const width = 720, height = 170, left = 26, floor = height - 22;
  const slot = (width - left) / usage.days.length;
  const thick = Math.min(16, slot * 0.5);
  const peak = Math.max(1, ...usage.days.map((day) => day.counts.reduce((sum, count) => sum + count, 0)));
  const step = Math.max(1, Math.ceil(peak / 3));
  const scale = (floor - 10) / (step * 3);
  const svg = s("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "AI calls for each of the last 14 days, by kind" });
  for (let tick = 0; tick <= 3; tick++) {
    const y = floor - tick * step * scale;
    svg.append(s("line", { class: "grid-line", x1: left, x2: width, y1: y, y2: y }), s("text", { x: left - 8, y: y + 4, "text-anchor": "end" }, tick * step));
  }
  usage.days.forEach((day, index) => {
    const x = left + index * slot + slot / 2;
    const group = s("g", {});
    let y = floor;
    day.counts.forEach((count, kind) => {
      if (!count) return;
      const tall = count * scale;
      group.append(s("rect", { x: x - thick / 2, y: y - tall + 1, width: thick, height: Math.max(1, tall - 2), rx: 2, fill: tones[kind % tones.length] }));
      y -= tall;
    });
    group.append(s("rect", { class: "hit", x: left + index * slot, y: 0, width: slot, height }));
    tip(group, dayText(day.day, { weekday: "short", month: "short", day: "numeric" }), usage.kinds.map((kind, at) => `${n(day.counts[at])} ${(names[kind] ?? kind).toLowerCase()}`));
    svg.append(group);
    if (index % 2 === 1) svg.append(s("text", { x, y: height - 1, "text-anchor": "middle" }, dayText(day.day)));
  });
  return h("div", { class: "chart" }, svg, h("div", { class: "key" }, usage.kinds.map((kind, at) => h("span", {}, h("i", { style: { "--c": tones[at % tones.length] } }), names[kind] ?? kind))));
}

// MARK: Start

async function start() {
  const { signedIn } = await api("session").catch(() => ({ signedIn: false }));
  if (!signedIn) return door();
  frame();
  if (route().screen !== "") api("overview").then((data) => { glance = data; paintStatus(); }).catch(() => {});
}

window.addEventListener("hashchange", () => {
  if (!root.querySelector(".shell")) return;
  window.scrollTo(0, 0);
  frame();
});
start();
