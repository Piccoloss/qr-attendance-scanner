(function () {
  "use strict";

  const ACCOUNTS_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQ0LTh1Bkdb2MZtpx9paleXnrV9lOI2L-wjQZfaiqGyBTDJkVwCqDd5mtV8ehGEc5euU-no8BbiRt_L/pub?gid=1897615540&single=true&output=csv";
  const ATTENDANCE_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQ0LTh1Bkdb2MZtpx9paleXnrV9lOI2L-wjQZfaiqGyBTDJkVwCqDd5mtV8ehGEc5euU-no8BbiRt_L/pub?gid=362139628&single=true&output=csv";
  const ATTENDANCE_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLScXMtDBWj6xSUghbShJ_AQcVqXkwEsEpXoOzHywWvzM_82ZLQ/viewform?usp=dialog";
  const ACCOUNT_SIGNUP_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSeeAVZ5PxGFpicaLyVtyleEgR3kdYiyDl9RuuC_iA9ee4vd_Q/viewform?usp=dialog";
  const ACCOUNT_SIGNUP_ENTRY_IDS = {
    email: "entry.2098377310",
    password: "entry.1733901246",
    fullName: "entry.629637464",
    location: "entry.287873001"
  };
  const FORM_ENTRY_IDS = {
    date: "entry.1424197630",
    location: "entry.342359256",
    name: "entry.1751401186",
    section: "entry.482273580"
  };
  const state = {
    connected: false,
    account: null,
    scanner: null,
    scanBusy: false,
    recentAttendance: new Set()
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function showStatus(id, message, kind) {
    const element = byId(id);
    if (!element) return;
    element.textContent = message || "";
    element.classList.remove("error", "success");
    if (kind) element.classList.add(kind);
  }

  function showScanResult(message, kind) {
    const element = byId("scan-result");
    element.textContent = message;
    element.classList.remove("hidden", "error", "success");
    if (kind) element.classList.add(kind);
  }

  async function testConnection() {
    showStatus("connection-status", "Checking the published CSVs…");
    try {
      const accounts = await readCsv(ACCOUNTS_CSV_URL);
      const logs = await readCsv(ATTENDANCE_CSV_URL);
      getAccountColumns(accounts[0] || []);
      getLogColumns(logs[0] || []);
      state.connected = true;
      showStatus("connection-status", "Connected. Accounts and attendance headers are available.", "success");
    } catch (error) {
      state.connected = false;
      showStatus("connection-status", error.message, "error");
    }
  }

  function addCacheBust(url) {
    const result = new URL(url);
    result.searchParams.set("_qrts", String(Date.now()));
    return result.toString();
  }

  async function readCsv(url) {
    let response;
    try {
      response = await fetch(addCacheBust(url), { cache: "no-store" });
    } catch (error) {
      throw new Error("Could not read the published CSV. Check the URL, publication settings, and browser network access.");
    }
    if (!response.ok) {
      throw new Error("Published CSV request failed (" + response.status + "). Check that the selected sheet is published to the web as CSV.");
    }
    const text = await response.text();
    if (!text.trim()) throw new Error("The published CSV is empty.");
    return parseCsv(text);
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const character = text[i];
      if (quoted) {
        if (character === '"' && text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          field += character;
        }
      } else if (character === '"') {
        quoted = true;
      } else if (character === ",") {
        row.push(field);
        field = "";
      } else if (character === "\n") {
        row.push(field.replace(/\r$/, ""));
        if (row.some(function (value) { return value.trim() !== ""; })) rows.push(row);
        row = [];
        field = "";
      } else {
        field += character;
      }
    }
    row.push(field.replace(/\r$/, ""));
    if (row.some(function (value) { return value.trim() !== ""; })) rows.push(row);
    return rows;
  }

  function normalizeHeader(value) {
    return String(value || "").replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function findHeaderIndex(headers, candidates) {
    const normalized = headers.map(normalizeHeader);
    for (let i = 0; i < candidates.length; i += 1) {
      const index = normalized.indexOf(normalizeHeader(candidates[i]));
      if (index !== -1) return index;
    }
    return -1;
  }

  function getAccountColumns(headers) {
    const columns = {
      email: findHeaderIndex(headers, ["email", "account email"]),
      password: findHeaderIndex(headers, ["password"]),
      name: findHeaderIndex(headers, ["account name", "name", "full name"]),
      active: findHeaderIndex(headers, ["active", "status"])
    };
    if (columns.email === -1 || columns.password === -1) {
      throw new Error('The accounts CSV needs "email" and "password" headers. Publish the accounts tab, not the Form responses tab.');
    }
    return columns;
  }

  function getLogColumns(headers) {
    const columns = {
      timestamp: findHeaderIndex(headers, ["timestamp", "scanned at", "logged at"]),
      date: findHeaderIndex(headers, ["attendance date", "date"]),
      location: findHeaderIndex(headers, ["location"]),
      name: findHeaderIndex(headers, ["account name", "name", "full name"]),
      email: findHeaderIndex(headers, ["email", "account email", "section"])
    };
    if (columns.date === -1 || columns.location === -1 || columns.name === -1 || columns.email === -1) {
      throw new Error('The responses CSV needs Date, Location, Name, and Section headers. The Form stores the account email in its Section answer.');
    }
    return columns;
  }

  function isInactive(value) {
    return ["inactive", "disabled", "false", "no", "0"].includes(String(value || "").trim().toLowerCase());
  }

  async function findAccount(email) {
    const rows = await readCsv(ACCOUNTS_CSV_URL);
    if (!rows.length) throw new Error("The published accounts CSV has no header row.");
    const columns = getAccountColumns(rows[0]);
    const soughtEmail = String(email || "").trim().toLowerCase();
    for (let i = 1; i < rows.length; i += 1) {
      const row = rows[i];
      if (String(row[columns.email] || "").trim().toLowerCase() !== soughtEmail) continue;
      if (columns.active !== -1 && isInactive(row[columns.active])) {
        throw new Error("This account is inactive. Contact the attendance administrator.");
      }
      return {
        email: String(row[columns.email]).trim(),
        password: String(row[columns.password] || ""),
        name: columns.name === -1 ? String(row[columns.email]).trim() : String(row[columns.name] || "").trim()
      };
    }
    return null;
  }

  function dateTimeInBrowserZone(date) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date);
    const values = {};
    parts.forEach(function (part) {
      if (part.type !== "literal") values[part.type] = part.value;
    });
    return {
      date: values.year + "-" + values.month + "-" + values.day,
      time: values.hour + ":" + values.minute + ":" + values.second
    };
  }

  async function signIn(event) {
    event.preventDefault();
    showStatus("signin-status", "Checking account…");
    const email = byId("email").value.trim();
    const password = byId("password").value;
    try {
      if (!state.connected) throw new Error("Wait for the published CSV connection check to finish.");
      const account = await findAccount(email);
      if (!account || account.password !== password) {
        throw new Error("The email or password is incorrect.");
      }
      state.account = account;
      byId("password").value = "";
      byId("account-name").textContent = account.name;
      byId("signin-card").classList.add("hidden");
      byId("generator-card").classList.remove("hidden");
      showStatus("signin-status", "");
    } catch (error) {
      showStatus("signin-status", error.message, "error");
    }
  }

  function signOut() {
    state.account = null;
    byId("signin-form").reset();
    byId("qr-result").classList.add("hidden");
    byId("generator-card").classList.add("hidden");
    byId("signin-card").classList.remove("hidden");
    showStatus("signin-status", "You have signed out.", "");
  }

  function getDeviceLocation() {
    if (!navigator.geolocation) {
      return Promise.reject(new Error("This browser does not support device location. Try a current browser on HTTPS."));
    }
    return new Promise(function (resolve, reject) {
      navigator.geolocation.getCurrentPosition(
        function (position) {
          const latitude = position.coords.latitude;
          const longitude = position.coords.longitude;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
              latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            reject(new Error("The browser returned invalid location coordinates."));
            return;
          }
          resolve(latitude.toFixed(5) + ", " + longitude.toFixed(5));
        },
        function (error) {
          if (error.code === 1) {
            reject(new Error("Location permission was denied. Allow location access in your browser settings to generate the QR."));
          } else if (error.code === 3) {
            reject(new Error("The device location request timed out. Check location services and try again."));
          } else {
            reject(new Error("The device could not determine a location. Check location services and try again."));
          }
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
      );
    });
  }

  async function generateQr(event) {
    event.preventDefault();
    const button = byId("generate-button");
    button.disabled = true;
    showStatus("generate-status", "Getting device location…");
    byId("qr-result").classList.add("hidden");
    try {
      if (!state.account) throw new Error("Sign in before generating a QR.");
      if (typeof window.QRCode !== "function") throw new Error("The QR generator library did not load. Reload the page and try again.");
      const location = await getDeviceLocation();
      const now = dateTimeInBrowserZone(new Date());
      const payload = {
        type: "attendance",
        version: 1,
        email: state.account.email,
        accountName: state.account.name,
        date: now.date,
        time: now.time,
        location: location
      };
      byId("qr-code").replaceChildren();
      new window.QRCode(byId("qr-code"), {
        text: JSON.stringify(payload),
        width: 280,
        height: 280,
        colorDark: "#153a3b",
        colorLight: "#ffffff",
        correctLevel: window.QRCode.CorrectLevel.M
      });
      byId("qr-account").textContent = state.account.name;
      byId("qr-datetime").textContent = now.date + " · " + now.time;
      byId("qr-location").textContent = location;
      byId("qr-result").classList.remove("hidden");
      showStatus("generate-status", "QR ready. Keep it open for the scanner.", "success");
    } catch (error) {
      showStatus("generate-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  function downloadQr() {
    const link = document.createElement("a");
    link.download = "attendance-qr.png";
    const canvas = byId("qr-code").querySelector("canvas");
    const image = byId("qr-code").querySelector("img");
    link.href = canvas ? canvas.toDataURL("image/png") : image ? image.src : "";
    if (!link.href) {
      showStatus("generate-status", "The QR image is not ready to download yet.", "error");
      return;
    }
    link.click();
  }

  function normalizeDate(value) {
    const date = String(value || "").trim();
    const iso = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
    return date;
  }

  function attendanceKey(email, date) {
    return String(email).trim().toLowerCase() + "|" + date;
  }

  function parseQr(text) {
    let payload;
    try {
      payload = JSON.parse(text);
    } catch (error) {
      throw new Error("This is not a valid attendance QR.");
    }
    if (!payload || payload.type !== "attendance" || payload.version !== 1) {
      throw new Error("This QR is not an attendance QR that this prototype recognizes.");
    }
    const required = ["email", "accountName", "date", "time", "location"];
    if (required.some(function (key) { return typeof payload[key] !== "string" || !payload[key].trim(); })) {
      throw new Error("The QR is missing account, date, time, or location information.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date) || !/^\d{2}:\d{2}:\d{2}$/.test(payload.time)) {
      throw new Error("The QR has an invalid date or time.");
    }
    return payload;
  }

  function getFormResponseUrl(formUrl) {
    const url = new URL(formUrl);
    url.pathname = url.pathname.replace(/\/viewform\/?$/, "/formResponse");
    url.search = "";
    url.hash = "";
    return url.toString();
  }

  function submitGoogleForm(formUrl, values, frameTitle) {
    const frame = document.createElement("iframe");
    const form = document.createElement("form");
    const frameName = "google-form-submit-" + Date.now();
    frame.name = frameName;
    frame.title = frameTitle;
    frame.hidden = true;
    frame.src = "about:blank";
    form.hidden = true;
    form.method = "POST";
    form.action = getFormResponseUrl(formUrl);
    form.target = frameName;

    Object.keys(values).forEach(function (name) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = values[name];
      form.appendChild(input);
    });

    document.body.appendChild(form);
    document.body.appendChild(frame);
    try {
      form.submit();
    } catch (error) {
      frame.remove();
      form.remove();
      throw new Error("Could not send the Google Form response: " + error.message);
    }
    form.remove();
    setTimeout(function () { frame.remove(); }, 30000);
  }

  function submitAttendanceForm(payload) {
    const values = {};
    values[FORM_ENTRY_IDS.date] = payload.date;
    values[FORM_ENTRY_IDS.location] = payload.location;
    values[FORM_ENTRY_IDS.name] = payload.accountName;
    values[FORM_ENTRY_IDS.section] = payload.email + "|" + payload.time;
    return submitGoogleForm(ATTENDANCE_FORM_URL, values, "Attendance form submission");
  }

  async function submitSignup(event) {
    event.preventDefault();
    const form = byId("signup-form");
    const button = byId("signup-submit");
    button.disabled = true;
    showStatus("signup-status", "Sending your sign-up request…");
    const values = {};
    values[ACCOUNT_SIGNUP_ENTRY_IDS.email] = byId("signup-email").value.trim();
    values[ACCOUNT_SIGNUP_ENTRY_IDS.password] = byId("signup-password").value;
    values[ACCOUNT_SIGNUP_ENTRY_IDS.fullName] = byId("signup-full-name").value.trim();
    values[ACCOUNT_SIGNUP_ENTRY_IDS.location] = byId("signup-location").value.trim();
    try {
      await submitGoogleForm(ACCOUNT_SIGNUP_FORM_URL, values, "Account sign-up form submission");
      form.reset();
      showStatus("signup-status", "Sign-up request sent. Wait for the public accounts CSV to update before signing in.", "success");
    } catch (error) {
      showStatus("signup-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function verifyAndRecord(text) {
    if (!state.connected) throw new Error("The published CSV connection is not ready yet.");
    const payload = parseQr(text);
    const now = dateTimeInBrowserZone(new Date());
    if (payload.date !== now.date) {
      throw new Error("This attendance QR is not for today. Generate a new QR and scan it again.");
    }
    const account = await findAccount(payload.email);
    if (!account || account.name !== payload.accountName) {
      throw new Error("This QR does not match an active account in the accounts CSV.");
    }

    const key = attendanceKey(payload.email, payload.date);
    if (state.recentAttendance.has(key)) {
      throw new Error("You already have attendance for today.");
    }
    const rows = await readCsv(ATTENDANCE_CSV_URL);
    if (!rows.length) throw new Error("The attendance CSV has no header row.");
    const columns = getLogColumns(rows[0]);
    for (let i = 1; i < rows.length; i += 1) {
      const row = rows[i];
      const identity = String(row[columns.email] || "").split("|")[0].trim().toLowerCase();
      const date = normalizeDate(row[columns.date]);
      if (identity === account.email.toLowerCase() && date === payload.date) {
        throw new Error("You already have attendance for today.");
      }
    }

    await submitAttendanceForm(payload);
    state.recentAttendance.add(key);
    return payload;
  }

  async function handleScan(text) {
    if (state.scanBusy) return;
    state.scanBusy = true;
    showScanResult("Checking the QR against the published attendance CSV…", "");
    try {
      const attendance = await verifyAndRecord(text);
      showScanResult(
        "Form submission request sent for " + attendance.accountName + " on " + attendance.date + " at " + attendance.time + " · " + attendance.location + ". Check the response sheet to confirm; the CSV may take a short time to update.",
        "success"
      );
    } catch (error) {
      showScanResult(error.message, "error");
    } finally {
      state.scanBusy = false;
    }
  }

  async function startScanner() {
    if (!window.Html5Qrcode) {
      showScanResult("The camera scanner library did not load. Use the QR contents field below or reload the page.", "error");
      return;
    }
    try {
      if (!state.scanner) state.scanner = new window.Html5Qrcode("qr-reader");
      byId("start-scan").disabled = true;
      await state.scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async function (decodedText) {
          if (state.scanBusy) return;
          state.scanBusy = true;
          try {
            await state.scanner.stop();
          } catch (error) {
            showScanResult("The QR was read, but the camera could not stop cleanly: " + error.message, "error");
          }
          byId("start-scan").disabled = false;
          byId("stop-scan").disabled = true;
          state.scanBusy = false;
          await handleScan(decodedText);
        },
        function () {}
      );
      byId("stop-scan").disabled = false;
      showScanResult("Camera ready. Point it at an attendance QR.", "");
    } catch (error) {
      byId("start-scan").disabled = false;
      byId("stop-scan").disabled = true;
      showScanResult("Could not start the camera: " + error.message + ". Check browser camera permission or paste the QR contents below.", "error");
    }
  }

  async function stopScanner() {
    if (!state.scanner || !state.scanner.isScanning) return;
    try {
      await state.scanner.stop();
    } catch (error) {
      showScanResult("Could not stop the camera: " + error.message, "error");
    }
    byId("start-scan").disabled = false;
    byId("stop-scan").disabled = true;
  }

  function initialize() {
    testConnection();

    if (document.body.dataset.page === "generator") {
      byId("signin-form").addEventListener("submit", signIn);
      byId("generate-form").addEventListener("submit", generateQr);
      byId("sign-out").addEventListener("click", signOut);
      byId("download-qr").addEventListener("click", downloadQr);
    } else if (document.body.dataset.page === "signup") {
      byId("signup-form").addEventListener("submit", submitSignup);
    } else {
      byId("start-scan").addEventListener("click", startScanner);
      byId("stop-scan").addEventListener("click", stopScanner);
      byId("manual-scan-form").addEventListener("submit", function (event) {
        event.preventDefault();
        handleScan(byId("qr-text").value.trim());
      });
    }
  }

  document.addEventListener("DOMContentLoaded", initialize);
}());
