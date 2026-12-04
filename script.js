const STUDENTS_KEY = "nfc_attendance_students_v1";
const LOGS_KEY = "nfc_attendance_logs_v1";

const startNfcBtn = document.getElementById("startNfcBtn");
const nfcSupportHint = document.getElementById("nfcSupportHint");
const usbInput = document.getElementById("usbInput");
const statusBanner = document.getElementById("statusBanner");
const regForm = document.getElementById("regForm");
const regUid = document.getElementById("regUid");
const regName = document.getElementById("regName");
const regRoll = document.getElementById("regRoll");
const logBody = document.getElementById("logBody");
const presentCount = document.getElementById("presentCount");
const studentList = document.getElementById("studentList");
const studentCount = document.getElementById("studentCount");

// Load & Save Helpers
function getStudents() {
    return JSON.parse(localStorage.getItem(STUDENTS_KEY) || "{}");
}

function saveStudents(students) {
    localStorage.setItem(STUDENTS_KEY, JSON.stringify(students));
}

function getLogs() {
    return JSON.parse(localStorage.getItem(LOGS_KEY) || "[]");
}

function saveLogs(logs) {
    localStorage.setItem(LOGS_KEY, JSON.stringify(logs));
}

function getTodayDate() {
    const now = new Date();
    return now.toISOString().split("T")[0];
}

function getCurrentTime() {
    return new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
    });
}

// Simple browser beep using Web Audio API (no external audio file needed)
function playBeep(type) {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = type === "success" ? 880 : 320;
        gain.gain.value = 0.1;
        osc.start();
        osc.stop(ctx.currentTime + (type === "success" ? 0.15 : 0.3));
    } catch (_) { }
}

function setStatus(message, type = "idle") {
    statusBanner.textContent = message;
    statusBanner.className = `status ${type}`;
}

// Normalizes UIDs and bridges Android Hex UIDs (e.g., 04:a1:b2:c3)
// with USB HID reader 10-digit decimal numbers
function getUidVariants(raw) {
    const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const variants = new Set([clean]);

    if (/^[0-9a-f]{8}$/.test(clean) || /^[0-9a-f]{14}$/.test(clean)) {
        const first4Bytes = clean.slice(0, 8);
        const bytes = first4Bytes.match(/.{2}/g);
        const bigEndianDec = parseInt(bytes.join(""), 16).toString();
        const littleEndianDec = parseInt([...bytes].reverse().join(""), 16).toString();

        variants.add(bigEndianDec);
        variants.add(bigEndianDec.padStart(10, "0"));
        variants.add(littleEndianDec);
        variants.add(littleEndianDec.padStart(10, "0"));
    } else if (/^\d+$/.test(clean)) {
        variants.add(clean.replace(/^0+/, "") || "0");
        variants.add(clean.padStart(10, "0"));
    }

    return [...variants];
}

function findStudentByUid(rawUid) {
    const students = getStudents();
    const scannedVariants = getUidVariants(rawUid);

    for (const [storedUid, info] of Object.entries(students)) {
        const storedVariants = getUidVariants(storedUid);
        if (scannedVariants.some((v) => storedVariants.includes(v))) {
            return { uid: storedUid, ...info };
        }
    }
    return null;
}

// Main Scan Handler (used by both Mobile Web NFC and Laptop USB Reader)
function handleCardScan(rawUid) {
    const cleanUid = rawUid.trim().toLowerCase();
    if (!cleanUid) return;

    const student = findStudentByUid(cleanUid);

    if (!student) {
        setStatus(`Unknown Card (${cleanUid}) — Register student below!`, "warn");
        regUid.value = cleanUid;
        regName.focus();
        playBeep("warn");
        return;
    }

    const today = getTodayDate();
    const logs = getLogs();
    const existing = logs.find(
        (entry) => entry.date === today && entry.uid === student.uid
    );

    if (existing) {
        setStatus(
            `Already Marked at ${existing.time}: ${student.name} (Roll ${student.roll})`,
            "warn"
        );
        playBeep("warn");
        return;
    }

    const time = getCurrentTime();
    logs.unshift({
        date: today,
        time,
        roll: student.roll,
        name: student.name,
        uid: student.uid,
        status: "Present"
    });

    saveLogs(logs);
    renderLogs();
    setStatus(`Marked Present: ${student.name} (Roll ${student.roll})`, "success");
    playBeep("success");
}

// Mobile Web NFC Setup (Android Chrome)
if (!("NDEFReader" in window)) {
    startNfcBtn.disabled = true;
    startNfcBtn.textContent = "Phone Web NFC Unavailable on This Browser";
    nfcSupportHint.textContent = "Use Android Chrome on mobile, or plug in a USB reader on PC.";
}

startNfcBtn.addEventListener("click", async () => {
    try {
        const ndef = new NDEFReader();
        await ndef.scan();
        startNfcBtn.disabled = true;
        startNfcBtn.textContent = "Phone NFC Active — Tap Card on Back";
        setStatus("NFC Ready! Hold your NFC card against the back of the phone.", "success");

        ndef.onreading = (event) => {
            if (event.serialNumber) {
                handleCardScan(event.serialNumber);
            } else {
                setStatus("Card detected, but no serial number was readable.", "error");
            }
        };

        ndef.onreadingerror = () => {
            setStatus("Card read error — hold the card steady and try again.", "error");
            playBeep("warn");
        };
    } catch (err) {
        setStatus(`NFC Error: ${err.message}`, "error");
    }
});

// Laptop USB Reader / Keyboard Emulation Input
usbInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        handleCardScan(usbInput.value);
        usbInput.value = "";
    }
});

// Keep USB input focused on desktop when not typing in registration fields
document.addEventListener("click", (e) => {
    if (!("NDEFReader" in window) && e.target.tagName !== "INPUT" && e.target.tagName !== "BUTTON") {
        usbInput.focus();
    }
});

// Register Student Form
regForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const uid = regUid.value.trim().toLowerCase();
    const name = regName.value.trim();
    const roll = regRoll.value.trim();
    if (!uid || !name || !roll) return;

    const students = getStudents();
    students[uid] = { name, roll };
    saveStudents(students);

    regForm.reset();
    renderStudents();
    setStatus(`Registered ${name} (Roll ${roll}). Tap card again to log attendance!`, "success");
    playBeep("success");
});

// Render Today's Logs
function renderLogs() {
    const today = getTodayDate();
    const todayLogs = getLogs().filter((entry) => entry.date === today);
    presentCount.textContent = todayLogs.length;

    if (todayLogs.length === 0) {
        logBody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#64748b;">No attendance recorded today.</td></tr>`;
        return;
    }

    logBody.innerHTML = todayLogs
        .map(
            (row) => `
      <tr>
        <td>${row.time}</td>
        <td>${row.roll}</td>
        <td>${row.name}</td>
        <td><span class="badge">${row.status}</span></td>
      </tr>`
        )
        .join("");
}

// Render Registered Students
function renderStudents() {
    const students = getStudents();
    const entries = Object.entries(students);
    studentCount.textContent = entries.length;

    if (entries.length === 0) {
        studentList.innerHTML = `<li style="color:#64748b;">No cards registered yet.</li>`;
        return;
    }

    studentList.innerHTML = entries
        .map(
            ([uid, info]) => `
      <li>
        <span><strong>${info.roll}</strong> — ${info.name} <small style="color:#64748b;">(${uid})</small></span>
        <button class="del-btn" onclick="deleteStudent('${uid}')" title="Remove">✕</button>
      </li>`
        )
        .join("");
}

window.deleteStudent = function (uid) {
    const students = getStudents();
    delete students[uid];
    saveStudents(students);
    renderStudents();
};

// Export CSV
document.getElementById("exportCsvBtn").addEventListener("click", () => {
    const logs = getLogs();
    if (logs.length === 0) {
        setStatus("No attendance records to export yet.", "warn");
        return;
    }

    const header = ["Date", "Time", "Roll No", "Student Name", "Card UID", "Status"];
    const rows = logs.map((r) => [
        r.date,
        r.time,
        `"${r.roll.replace(/"/g, '""')}"`,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${r.uid}"`,
        r.status
    ]);

    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `attendance_${getTodayDate()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
});

// Clear Today's Logs
document.getElementById("clearLogsBtn").addEventListener("click", () => {
    const today = getTodayDate();
    const remaining = getLogs().filter((entry) => entry.date !== today);
    saveLogs(remaining);
    renderLogs();
    setStatus("Cleared today's attendance logs.", "idle");
});

// Initial Render
renderStudents();
renderLogs();