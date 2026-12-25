const firebaseConfig = {
  apiKey: "AIzaSyDI90juhgTmNBv_lTcCkImhe4GfNlef6YQ",
  authDomain: "auction-auction-d049a.firebaseapp.com",
  databaseURL: "https://auction-auction-d049a-default-rtdb.asia-southeast1.firebasedatabase.app/",
  projectId: "auction-auction-d049a",
  storageBucket: "auction-auction-d049a.firebasestorage.app",
  messagingSenderId: "150739598900",
  appId: "1:150739598900:web:63874caa1fe7f74bf85461"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const storage = firebase.storage();

/* ================= SOUND EFFECTS ================= */
const kbcWin  = new Audio("https://assets.mixkit.co/active_storage/sfx/2019/2019-preview.mp3");
const kbcLose = new Audio("https://assets.mixkit.co/active_storage/sfx/2020/2020-preview.mp3");
kbcWin.volume  = 0.9;
kbcLose.volume = 0.9;

/* ================= DEFAULTS & GLOBALS ================= */
const DEFAULT_TEAMS = ["SHP", "DGT", "BV", "VE", "BCC", "SA"];
const DEFAULT_ADMIN_PASSWORD = "124421";
const DEFAULT_OWNER_PASSWORDS = {
  SHP: "26786",
  DGT: "26202",
  BV:  "26914",
  VE:  "26731",
  BCC: "26983",
  SA:  "26500"
};

let TEAMS = [...DEFAULT_TEAMS];
let allTeamsData = {};
let latestAuction = null;
let latestSoldPlayers = {};

let role = "";
let isLoggedIn = false;
let hideTimer = null;
let announceTimer = null;
let adminPhotoPreviewUrl = null;
let photoUploadInProgress = false;
let autoIncrement = true;

/* ================= HELPERS ================= */
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeTeamCode(raw) {
  return String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 16);
}

function getEffectiveTeamPassword(teamName, teamData) {
  if (teamData && typeof teamData.loginPassword === "string" && teamData.loginPassword.length > 0) {
    return teamData.loginPassword;
  }
  return DEFAULT_OWNER_PASSWORDS[teamName] || "";
}

function generateTeamPin(inputId) {
  const pin = String(Math.floor(10000 + Math.random() * 90000));
  const el = document.getElementById(inputId);
  if (el) el.value = pin;
}

/* ================= LOGIN / SESSION ================= */
function showAuthenticatedUI() {
  document.getElementById("loginBox").style.display = "none";
  document.getElementById("app").style.display = "block";

  const adminPanel = document.getElementById("adminPanel");
  const ownerPanel = document.getElementById("ownerPanel");
  const ownerHeader = document.getElementById("ownerHeader");
  const bottomNav = document.getElementById("bottomNav");
  const roleChip = document.getElementById("roleChip");
  const sideManageBtn = document.getElementById("sideManageBtn");
  const mobileManageBtn = document.getElementById("mobileManageBtn");

  if (role === "ADMIN") {
    adminPanel.style.display = "block";
    ownerPanel.style.display = "none";
    ownerHeader.style.display = "none";
    roleChip.textContent = "ADMIN";
    if (sideManageBtn) sideManageBtn.style.display = "";
    if (mobileManageBtn) mobileManageBtn.style.display = "";
  } else {
    adminPanel.style.display = "none";
    ownerPanel.style.display = "flex";
    ownerHeader.style.display = "inline-flex";
    roleChip.textContent = "TEAM OWNER";
    document.getElementById("ownerTeam").innerText = role;
    if (sideManageBtn) sideManageBtn.style.display = "none";
    if (mobileManageBtn) mobileManageBtn.style.display = "none";
  }

  bottomNav.style.display = "";
  showTab("live");

  // Re-render live panels so MY TEAM / MY PLAYER highlights match the current user
  updateOwnerButtons(latestAuction);
  updateAutoIncButton();
  renderTeamLights();
  renderTeamStatus();
  renderSoldPlayers();
  if (role === "ADMIN") {
    refreshTeamNames().catch(console.error);
  }
}

async function restoreSession() {
  const savedRole = sessionStorage.getItem("role");
  const savedTeam = sessionStorage.getItem("team");

  if (savedRole === "ADMIN") {
    role = "ADMIN";
  } else if (savedRole === "OWNER" && savedTeam) {
    try {
      const teamSnap = await db.ref("teams/" + savedTeam).once("value");
      const teamData = teamSnap.val();
      if (teamData && teamData.active !== false) {
        role = savedTeam;
      } else if (!teamSnap.exists() && DEFAULT_TEAMS.includes(savedTeam)) {
        role = savedTeam;
      } else {
        sessionStorage.removeItem("role");
        sessionStorage.removeItem("team");
        return;
      }
    } catch (err) {
      console.error("Session restore error:", err);
      return;
    }
  } else {
    sessionStorage.removeItem("role");
    sessionStorage.removeItem("team");
    return;
  }

  isLoggedIn = true;
  showAuthenticatedUI();

  try {
    await migrateLegacyTeamNames();
    if (role === "ADMIN") {
      const teamsSnap = await db.ref("teams").once("value");
      if (!teamsSnap.exists()) await initTeams();
    }
  } catch (error) {
    console.error("Could not restore auction session:", error);
  }
}

async function handleLogin() {
  const u = sanitizeTeamCode(document.getElementById("loginUser").value);
  const k = document.getElementById("loginKey").value.trim();

  if (!u || !k) {
    alert("Please enter both Account and Pass key.");
    return;
  }

  try {
    if (u === "ADMIN") {
      const passSnap = await db.ref("settings/adminPassword").once("value");
      const expectedAdminPass = (passSnap.exists() && passSnap.val()) ? String(passSnap.val()) : DEFAULT_ADMIN_PASSWORD;
      if (k !== expectedAdminPass) {
        alert("Wrong ADMIN pass key.");
        return;
      }
      role = "ADMIN";
      isLoggedIn = true;
      sessionStorage.setItem("role", "ADMIN");
      sessionStorage.removeItem("team");

      showAuthenticatedUI();
      await migrateLegacyTeamNames();
      const teamsSnap = await db.ref("teams").once("value");
      if (!teamsSnap.exists()) await initTeams();
      return;
    }

    const teamSnap = await db.ref("teams/" + u).once("value");
    if (teamSnap.exists()) {
      const teamData = teamSnap.val() || {};
      if (teamData.active === false) {
        alert("This team is currently archived/inactive. Contact ADMIN.");
        return;
      }
      const expectedPass = getEffectiveTeamPassword(u, teamData);
      if (!expectedPass || k !== expectedPass) {
        alert("Wrong team pass key.");
        return;
      }
    } else if (DEFAULT_OWNER_PASSWORDS[u]) {
      if (k !== DEFAULT_OWNER_PASSWORDS[u]) {
        alert("Wrong team pass key.");
        return;
      }
    } else {
      alert("Team not found. Check your team code or contact ADMIN.");
      return;
    }

    role = u;
    isLoggedIn = true;
    sessionStorage.setItem("role", "OWNER");
    sessionStorage.setItem("team", u);

    showAuthenticatedUI();
    await migrateLegacyTeamNames();
  } catch (err) {
    console.error("Login failed:", err);
    alert("Could not sign in right now. Check your internet connection and try again.");
  }
}

/* ================= LEGACY TEAM NAME MIGRATION ================= */
const LEGACY_TEAM_MAP = { AG: "DGT", LIT: "VE", LS: "BCC", CM: "SA" };

async function migrateLegacyTeamNames() {
  const rootSnap = await db.ref().once("value");
  const root = rootSnap.val() || {};
  const updates = {};
  const teamsData = root.teams || {};

  Object.entries(LEGACY_TEAM_MAP).forEach(([oldName, newName]) => {
    if (teamsData[oldName] && !teamsData[newName]) {
      updates["teams/" + newName] = teamsData[oldName];
      updates["teams/" + oldName] = null;
    }
  });

  const remapTeam = value => LEGACY_TEAM_MAP[value] || value;
  const auction = root.auction || {};
  if (auction.lastBid) updates["auction/lastBid"] = remapTeam(auction.lastBid);
  if (auction.result && auction.result.team) updates["auction/result/team"] = remapTeam(auction.result.team);
  if (auction.lastSold && auction.lastSold.team) updates["auction/lastSold/team"] = remapTeam(auction.lastSold.team);
  if (auction.activePair && typeof auction.activePair === "object") {
    const pair = {};
    Object.entries(auction.activePair).forEach(([team, active]) => {
      pair[remapTeam(team)] = active;
    });
    updates["auction/activePair"] = pair;
  }

  Object.entries(root.soldPlayers || {}).forEach(([id, player]) => {
    if (player && player.team && remapTeam(player.team) !== player.team) {
      updates["soldPlayers/" + id + "/team"] = remapTeam(player.team);
    }
  });

  if (Object.keys(updates).length) await db.ref().update(updates);
}

/* ================= INIT ================= */
async function initTeams() {
  const updates = {};
  DEFAULT_TEAMS.forEach(t => {
    updates["teams/" + t] = {
      purse: 1200,
      defaultPurse: 1200,
      slots: 6,
      maxSlots: 6,
      active: true,
      loginPassword: DEFAULT_OWNER_PASSWORDS[t] || ""
    };
  });
  await db.ref().update(updates);
}

/* ================= ADMIN AUCTION FUNCTIONS ================= */
async function nextPlayer() {
  if (role !== "ADMIN") return;
  const bp = parseInt(document.getElementById("basePrice").value, 10) || 50;
  const playerName = (document.getElementById("playerInput").value || "").trim() || "Unknown";

  let preparedPhotoUrl = null;
  try {
    preparedPhotoUrl = await getSelectedCardDataUrl();
  } catch (err) {
    alert("Player Card error: " + (err.message || "Could not process image."));
    return;
  }

  await db.ref("announcement").remove();
  await db.ref("auction").set({
    player:           playerName,
    price:            bp,
    lastBid:          "-",
    lock:             false,
    activePair:       {},
    lastBidderLocked: null,
    lastDroppedOut:   null,
    canIncrease:      false,
    result:           null,
    playerPhotoUrl:   preparedPhotoUrl,
    playerPhotoPath:  null
  });

  resetAdminCardInputs();
}

function increasePrice() {
  db.ref("auction").transaction(a => {
    if (!a)             return a;
    if (!a.canIncrease) return a;

    a.price += 10;
    a.lastBidderLocked = null;
    a.canIncrease      = false;
    a.lock             = false;
    return a;
  });
}

function updateAutoIncButton() {
  const btn = document.getElementById("autoIncBtn");
  if (!btn) return;
  btn.textContent = autoIncrement ? "Auto +10: ON" : "Auto +10: OFF";
  btn.className = autoIncrement ? "success-btn" : "secondary-btn";
  btn.title = autoIncrement
    ? "Automatic +10 after each bid is ON. Click to stop."
    : "Automatic +10 is OFF (manual mode). Click to enable.";
}

async function toggleAutoIncrement() {
  if (role !== "ADMIN") return;
  const nextVal = !autoIncrement;
  await db.ref("settings/autoIncrement").set(nextVal);
}

function sold() {
  db.ref("auction").once("value", snap => {
    const a = snap.val();
    if (!a || a.lastBid === "-") return;

    db.ref("teams/" + a.lastBid).transaction(t => {
      if (!t || t.purse < a.price || t.slots <= 0) return t;
      t.purse -= a.price;
      t.slots -= 1;
      return t;
    });

    db.ref("auction").update({
      result: {
        status: "SOLD",
        team:   a.lastBid,
        price:  a.price
      },
      lastSold: {
        player:    a.player,
        team:      a.lastBid,
        price:     a.price,
        photoUrl:  a.playerPhotoUrl || null,
        photoPath: a.playerPhotoPath || null
      },
      activePair: {},
      lastDroppedOut: null,
      lock: true
    });

    kbcWin.currentTime = 0;
    kbcWin.play().catch(() => {});

    db.ref("soldPlayers").push({
      player:    a.player,
      team:      a.lastBid,
      price:     a.price,
      photoUrl:  a.playerPhotoUrl || null,
      photoPath: a.playerPhotoPath || null,
      time:      Date.now()
    });
  });
}

function unsold() {
  db.ref("auction").update({
    result:     { status: "UNSOLD" },
    activePair:     {},
    lastDroppedOut: null,
    lock:           true
  });

  kbcLose.currentTime = 0;
  kbcLose.play().catch(() => {});
}

function undoSold() {
  if (!confirm("Undo last SOLD player?")) return;

  db.ref("auction/lastSold").once("value", snap => {
    if (!snap.exists()) {
      alert("Nothing to undo.");
      return;
    }

    const ls = snap.val();

    db.ref("teams/" + ls.team).transaction(t => {
      if (!t) return t;
      t.purse += ls.price;
      t.slots += 1;
      return t;
    });

    db.ref("soldPlayers").limitToLast(1).once("value", s => {
      s.forEach(c => c.ref.remove());
    });

    db.ref("auction").update({
      player:          ls.player,
      price:           ls.price,
      lastBid:         "-",
      lock:            false,
      activePair:      {},
      lastDroppedOut:  null,
      result:          null,
      lastSold:        null,
      canIncrease:     false,
      playerPhotoUrl:  ls.photoUrl || null,
      playerPhotoPath: ls.photoPath || null
    });

    alert("UNDO successful.");
  });
}

async function resetAuction() {
  if (!confirm("Are you sure you want to RESET the entire auction? This clears sold players, Player Cards, and resets all team purses and slots.")) return;

  try {
    // Best-effort cleanup of any legacy Firebase Storage files (never blocks reset)
    try {
      const photosSnap = await db.ref("auctionPhotos").once("value");
      const paths = [];
      photosSnap.forEach(child => {
        const data = child.val() || {};
        if (data.path) paths.push(data.path);
      });
      const currentSnap = await db.ref("auction/playerPhotoPath").once("value");
      if (currentSnap.exists() && currentSnap.val()) paths.push(currentSnap.val());

      await Promise.all(paths.map(async path => {
        try { await storage.ref(path).delete(); } catch (_) {}
      }));
    } catch (_) {}

    const teamsSnap = await db.ref("teams").once("value");
    const teamsVal = teamsSnap.val() || {};
    const teamResetPromises = Object.entries(teamsVal).map(([name, t]) => {
      const resetPurse = Number.isFinite(Number(t.defaultPurse)) ? Number(t.defaultPurse) : 1200;
      const resetSlots = Number.isInteger(Number(t.maxSlots)) && Number(t.maxSlots) > 0 ? Number(t.maxSlots) : 6;
      return db.ref("teams/" + name).update({
        purse: resetPurse,
        slots: resetSlots,
        active: t.active !== false
      });
    });

    await Promise.all([
      db.ref("soldPlayers").remove(),
      db.ref("auctionPhotos").remove(),
      ...teamResetPromises,
      db.ref("auction").set({
        player: "Waiting…",
        price: 0,
        lastBid: "-",
        lock: true,
        activePair: {},
        lastBidderLocked: null,
        lastDroppedOut: null,
        canIncrease: false,
        result: null,
        lastSold: null,
        playerPhotoUrl: null,
        playerPhotoPath: null
      }),
      db.ref("announcement").remove()
    ]);

    resetAdminCardInputs();
    alert("Auction RESET successful. All teams, sold history, and Player Cards have been reset.");
  } catch (error) {
    console.error("Auction reset failed:", error);
    alert("Reset could not be completed. Check your Firebase Realtime Database connection and try again.");
  }
}

function announce(msg) {
  db.ref("announcement").set({ text: msg, time: Date.now() });
}

/* ================= PLAYER CARD SYSTEM (REALTIME DB + URL) ================= */
function resetAdminCardInputs() {
  const fileInput = document.getElementById("playerPhotoInput");
  const urlInput = document.getElementById("playerPhotoUrlInput");
  const preview = document.getElementById("adminPhotoPreview");
  if (fileInput) fileInput.value = "";
  if (urlInput) urlInput.value = "";
  if (adminPhotoPreviewUrl) {
    URL.revokeObjectURL(adminPhotoPreviewUrl);
    adminPhotoPreviewUrl = null;
  }
  if (preview) preview.innerHTML = "<span>CARD PREVIEW</span>";
}

function setAdminPreviewImage(src) {
  const preview = document.getElementById("adminPhotoPreview");
  if (!preview) return;
  if (!src) {
    preview.innerHTML = "<span>CARD PREVIEW</span>";
    return;
  }
  preview.innerHTML = "";
  const img = document.createElement("img");
  img.src = src;
  img.alt = "Selected Player Card preview";
  img.onerror = () => {
    preview.innerHTML = "<span>INVALID IMAGE</span>";
  };
  preview.appendChild(img);
}

function previewPlayerPhoto(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    alert("Please choose a valid image file (JPG, PNG, or WebP).");
    event.target.value = "";
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    alert("Please choose an image smaller than 15 MB.");
    event.target.value = "";
    return;
  }
  const urlInput = document.getElementById("playerPhotoUrlInput");
  if (urlInput) urlInput.value = "";

  if (adminPhotoPreviewUrl) URL.revokeObjectURL(adminPhotoPreviewUrl);
  adminPhotoPreviewUrl = URL.createObjectURL(file);
  setAdminPreviewImage(adminPhotoPreviewUrl);
}

function previewPlayerPhotoUrl(url) {
  const clean = String(url || "").trim();
  const fileInput = document.getElementById("playerPhotoInput");
  if (clean && fileInput) fileInput.value = "";
  if (!clean) {
    setAdminPreviewImage(null);
    return;
  }
  if (/^https?:\/\//i.test(clean) || /^data:image\//i.test(clean)) {
    setAdminPreviewImage(clean);
  }
}

function compressImageToDataUrl(file, maxEdge = 640, maxLength = 180000) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(objectUrl);

        const qualities = [0.84, 0.74, 0.64, 0.52, 0.42];
        let dataUrl = canvas.toDataURL("image/jpeg", qualities[0]);
        for (let i = 1; i < qualities.length && dataUrl.length > maxLength; i++) {
          dataUrl = canvas.toDataURL("image/jpeg", qualities[i]);
        }
        resolve(dataUrl);
      } catch (e) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Could not compress this image."));
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read this image file."));
    };
    image.src = objectUrl;
  });
}

async function getSelectedCardDataUrl() {
  const fileInput = document.getElementById("playerPhotoInput");
  const urlInput = document.getElementById("playerPhotoUrlInput");
  const file = fileInput && fileInput.files && fileInput.files[0];
  const pastedUrl = urlInput ? urlInput.value.trim() : "";

  if (file) {
    return await compressImageToDataUrl(file);
  }
  if (pastedUrl) {
    if (!/^https?:\/\//i.test(pastedUrl) && !/^data:image\//i.test(pastedUrl)) {
      throw new Error("Please enter a valid http:// or https:// image URL.");
    }
    return pastedUrl;
  }
  return null;
}

async function uploadPlayerPhoto() {
  if (role !== "ADMIN") return alert("Only admin can upload a Player Card.");
  if (photoUploadInProgress) return;

  const button = document.getElementById("uploadPhotoBtn");
  photoUploadInProgress = true;
  if (button) { button.disabled = true; button.textContent = "Saving…"; }

  try {
    const currentSnap = await db.ref("auction").once("value");
    const currentAuction = currentSnap.val() || {};
    if (!currentAuction.player || currentAuction.player === "Waiting…") {
      throw new Error("Set the current player first by clicking Next player.");
    }

    const cardUrl = await getSelectedCardDataUrl();
    if (!cardUrl) {
      throw new Error("Choose a Player Card image or paste an image URL first.");
    }

    await db.ref("auction").update({
      playerPhotoUrl: cardUrl,
      playerPhotoPath: null
    });

    resetAdminCardInputs();
    alert("Player Card updated live!");
  } catch (error) {
    console.error("Player Card save failed:", error);
    alert("Player Card update failed: " + (error.message || "Please try again."));
  } finally {
    photoUploadInProgress = false;
    if (button) { button.disabled = false; button.textContent = "Upload card"; }
  }
}

async function clearPlayerPhoto() {
  if (role !== "ADMIN") return;
  const hadSelection = Boolean(
    (document.getElementById("playerPhotoInput")?.files?.length) ||
    (document.getElementById("playerPhotoUrlInput")?.value?.trim())
  );
  resetAdminCardInputs();

  if (latestAuction && latestAuction.playerPhotoUrl) {
    if (!hadSelection || confirm("Also remove the Player Card from the current live player?")) {
      await db.ref("auction").update({ playerPhotoUrl: null, playerPhotoPath: null });
    }
  }
}

/* ================= LIGHTBOX ================= */
function openCardLightbox(src, caption) {
  if (!src) return;
  const modal = document.getElementById("cardLightbox");
  const img = document.getElementById("lightboxImg");
  const cap = document.getElementById("lightboxCaption");
  if (!modal || !img) return;
  img.src = src;
  if (cap) cap.textContent = caption || "Player Card";
  modal.style.display = "grid";
}

function closeCardLightbox() {
  const modal = document.getElementById("cardLightbox");
  const img = document.getElementById("lightboxImg");
  if (modal) modal.style.display = "none";
  if (img) img.src = "";
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeCardLightbox();
    closeEditTeamModal();
  }
});

/* ================= ADMIN TEAM MANAGEMENT ================= */
async function refreshTeamNames() {
  const snap = await db.ref("teams").once("value");
  allTeamsData = snap.val() || {};
  TEAMS = Object.keys(allTeamsData)
    .filter(name => allTeamsData[name] && allTeamsData[name].active !== false)
    .sort();
  renderAdminTeams(allTeamsData);
  renderTeamStatus();
  renderTeamLights();
}

function renderAdminTeams(data) {
  const host = document.getElementById("adminTeamList");
  const entries = Object.entries(data || {}).sort(([a], [b]) => a.localeCompare(b));

  let activeCount = 0;
  let archivedCount = 0;
  let totalPurse = 0;

  entries.forEach(([, team]) => {
    if (!team) return;
    if (team.active === false) {
      archivedCount++;
    } else {
      activeCount++;
      totalPurse += Number(team.purse) || 0;
    }
  });

  const activeEl = document.getElementById("manageActiveCount");
  const archivedEl = document.getElementById("manageArchivedCount");
  const purseEl = document.getElementById("manageTotalPurse");
  const totalLabel = document.getElementById("manageTeamTotalLabel");
  if (activeEl) activeEl.textContent = String(activeCount).padStart(2, "0");
  if (archivedEl) archivedEl.textContent = String(archivedCount).padStart(2, "0");
  if (purseEl) purseEl.textContent = "₹" + totalPurse;
  if (totalLabel) totalLabel.textContent = `${entries.length} team${entries.length === 1 ? "" : "s"}`;

  if (!host) return;
  host.innerHTML = "";

  if (!entries.length) {
    host.innerHTML = '<div class="empty-state">No teams registered yet. Add your first team above.</div>';
    return;
  }

  entries.forEach(([name, team]) => {
    if (!team) return;
    const isArchived = team.active === false;
    const maxSlots = Number.isInteger(Number(team.maxSlots)) && Number(team.maxSlots) > 0 ? Number(team.maxSlots) : 6;
    const passVal = getEffectiveTeamPassword(name, team);

    const row = document.createElement("div");
    row.className = `admin-team-row ${isArchived ? "is-archived" : ""}`;

    const info = document.createElement("div");
    info.className = "admin-team-info";

    const titleRow = document.createElement("div");
    titleRow.className = "admin-team-title-row";
    const title = document.createElement("b");
    title.textContent = name;
    const pill = document.createElement("span");
    pill.className = `status-pill ${isArchived ? "archived" : "active"}`;
    pill.textContent = isArchived ? "Archived" : "Active";
    titleRow.append(title, pill);

    const meta = document.createElement("div");
    meta.className = "admin-team-meta";

    const statsSpan = document.createElement("span");
    statsSpan.textContent = `Purse: ₹${team.purse ?? 0} · Slots: ${team.slots ?? 0}/${maxSlots}`;

    const passChip = document.createElement("span");
    passChip.className = "pass-chip";
    const passText = document.createElement("span");
    passText.textContent = passVal ? "•••••" : "(none)";
    const passToggle = document.createElement("button");
    passToggle.type = "button";
    passToggle.className = "pass-toggle-btn";
    passToggle.textContent = "Show";
    let revealed = false;
    passToggle.onclick = () => {
      revealed = !revealed;
      passText.textContent = revealed ? (passVal || "(none)") : (passVal ? "•••••" : "(none)");
      passToggle.textContent = revealed ? "Hide" : "Show";
    };
    passChip.append("Key: ", passText, passToggle);

    meta.append(statsSpan, passChip);
    info.append(titleRow, meta);

    const actions = document.createElement("div");
    actions.className = "admin-team-actions";

    const editBtn = document.createElement("button");
    editBtn.className = "secondary-btn";
    editBtn.textContent = "Edit";
    editBtn.onclick = () => openEditTeamModal(name);

    const toggleBtn = document.createElement("button");
    toggleBtn.className = isArchived ? "success-btn" : "warning-btn";
    toggleBtn.textContent = isArchived ? "Restore" : "Archive";
    toggleBtn.onclick = async () => {
      if (!confirm(`${isArchived ? "Restore" : "Archive"} team ${name}? Sold-player history is preserved.`)) return;
      await db.ref("teams/" + name).update({ active: isArchived });
      if (!isArchived) {
        await db.ref("auction/activePair/" + name).remove();
      }
    };

    const removeBtn = document.createElement("button");
    removeBtn.className = "danger-btn";
    removeBtn.textContent = "Remove";
    removeBtn.onclick = async () => {
      if (!confirm(`Permanently remove team ${name}? Its login and purse record will be deleted (sold-player history remains).`)) return;
      await Promise.all([
        db.ref("teams/" + name).remove(),
        db.ref("auction/activePair/" + name).remove()
      ]);
    };

    actions.append(editBtn, toggleBtn, removeBtn);
    row.append(info, actions);
    host.append(row);
  });
}

async function addTeam() {
  if (role !== "ADMIN") return alert("Admin only.");
  const name = sanitizeTeamCode(document.getElementById("newTeamName").value);
  const password = (document.getElementById("newTeamPassword").value || "").trim();
  const purse = Number(document.getElementById("newTeamPurse").value);
  const slots = Number(document.getElementById("newTeamSlots").value);

  if (!name || name === "ADMIN") {
    return alert("Enter a valid team code (letters, numbers, _ or -, and not ADMIN).");
  }
  if (!password) {
    return alert("Enter a pass key for the team.");
  }
  if (!Number.isFinite(purse) || purse < 0) {
    return alert("Enter a valid non-negative starting purse.");
  }
  if (!Number.isInteger(slots) || slots < 1) {
    return alert("Enter a valid whole number (at least 1) for squad slots.");
  }

  const ref = db.ref("teams/" + name);
  const exists = await ref.once("value");
  if (exists.exists()) {
    return alert(`Team "${name}" already exists (check if it is archived). Edit or restore it instead.`);
  }

  await ref.set({
    purse,
    defaultPurse: purse,
    slots,
    maxSlots: slots,
    active: true,
    loginPassword: password,
    createdAt: Date.now()
  });

  document.getElementById("newTeamName").value = "";
  document.getElementById("newTeamPassword").value = "";
  alert(`Team ${name} added! They can now sign in with Account "${name}" and their pass key.`);
}

function openEditTeamModal(teamName) {
  const team = allTeamsData[teamName];
  if (!team) return;

  document.getElementById("editModalTitle").textContent = `Edit ${teamName}`;
  document.getElementById("editOriginalTeamName").value = teamName;
  document.getElementById("editTeamName").value = teamName;
  document.getElementById("editTeamPassword").value = getEffectiveTeamPassword(teamName, team);
  document.getElementById("editTeamPurse").value = team.purse ?? 1200;
  document.getElementById("editTeamDefaultPurse").value = team.defaultPurse ?? 1200;
  document.getElementById("editTeamSlots").value = team.slots ?? 6;
  document.getElementById("editTeamMaxSlots").value = team.maxSlots ?? 6;

  document.getElementById("editTeamModal").style.display = "grid";
}

function closeEditTeamModal() {
  const modal = document.getElementById("editTeamModal");
  if (modal) modal.style.display = "none";
}

async function saveTeamEdit() {
  if (role !== "ADMIN") return;
  const oldName = document.getElementById("editOriginalTeamName").value;
  const newName = sanitizeTeamCode(document.getElementById("editTeamName").value);
  const password = (document.getElementById("editTeamPassword").value || "").trim();
  const purse = Number(document.getElementById("editTeamPurse").value);
  const defaultPurse = Number(document.getElementById("editTeamDefaultPurse").value);
  const slots = Number(document.getElementById("editTeamSlots").value);
  const maxSlots = Number(document.getElementById("editTeamMaxSlots").value);

  if (!newName || newName === "ADMIN") {
    return alert("Enter a valid team code (cannot be ADMIN).");
  }
  if (!password) {
    return alert("Team pass key cannot be empty.");
  }
  if (!Number.isFinite(purse) || purse < 0 || !Number.isFinite(defaultPurse) || defaultPurse < 0) {
    return alert("Enter valid non-negative purse amounts.");
  }
  if (!Number.isInteger(slots) || slots < 0 || !Number.isInteger(maxSlots) || maxSlots < 1) {
    return alert("Enter valid whole numbers for slots.");
  }

  const existing = allTeamsData[oldName] || {};
  const updatedRecord = {
    ...existing,
    purse,
    defaultPurse,
    slots,
    maxSlots,
    loginPassword: password,
    active: existing.active !== false
  };

  try {
    if (newName !== oldName) {
      const targetSnap = await db.ref("teams/" + newName).once("value");
      if (targetSnap.exists()) {
        return alert(`A team named "${newName}" already exists. Choose a different code.`);
      }

      const rootSnap = await db.ref().once("value");
      const root = rootSnap.val() || {};
      const updates = {};
      updates["teams/" + newName] = updatedRecord;
      updates["teams/" + oldName] = null;

      const auction = root.auction || {};
      if (auction.lastBid === oldName) updates["auction/lastBid"] = newName;
      if (auction.lastBidderLocked === oldName) updates["auction/lastBidderLocked"] = newName;
      if (auction.result && auction.result.team === oldName) updates["auction/result/team"] = newName;
      if (auction.lastSold && auction.lastSold.team === oldName) updates["auction/lastSold/team"] = newName;
      if (auction.activePair && auction.activePair[oldName] !== undefined) {
        updates["auction/activePair/" + newName] = auction.activePair[oldName];
        updates["auction/activePair/" + oldName] = null;
      }

      Object.entries(root.soldPlayers || {}).forEach(([id, p]) => {
        if (p && p.team === oldName) {
          updates["soldPlayers/" + id + "/team"] = newName;
        }
      });

      await db.ref().update(updates);
    } else {
      await db.ref("teams/" + oldName).update(updatedRecord);
    }

    closeEditTeamModal();
  } catch (err) {
    console.error("Failed to save team:", err);
    alert("Could not save team changes. Please try again.");
  }
}

async function updateAdminPassword() {
  if (role !== "ADMIN") return;
  const input = document.getElementById("newAdminPassword");
  const nextPass = (input ? input.value : "").trim();
  if (nextPass.length < 4) {
    return alert("Please enter an Admin pass key of at least 4 characters.");
  }
  await db.ref("settings/adminPassword").set(nextPass);
  input.value = "";
  alert("Admin pass key updated successfully.");
}

/* ================= OWNER FUNCTIONS ================= */
function bid() {
  db.ref("auction").once("value", snap => {
    const a = snap.val();
    if (!a || a.lock || a.result) return;

    if (a.lastBid === role) {
      alert("You are the current highest bidder!");
      return;
    }

    db.ref("teams/" + role).once("value", ts => {
      const t = ts.val();
      if (!t || t.active === false) {
        alert("Your team is currently inactive.");
        return;
      }
      if (t.purse < a.price || t.slots <= 0) {
        alert("Not enough purse or slots.");
        return;
      }

      const pair = a.activePair || {};
      const participants = Object.keys(pair);

      if (participants.length >= 2 && !pair[role]) {
        alert("Bidding limit reached (2 teams max). Wait for someone to drop out!");
        return;
      }

      pair[role] = true;

      if (autoIncrement) {
        db.ref("auction").update({
          activePair:       pair,
          lastBid:          role,
          price:            (Number(a.price) || 0) + 10,
          lastBidderLocked: null,
          lastDroppedOut:   null,
          lock:             false,
          canIncrease:      false
        });
      } else {
        db.ref("auction").update({
          activePair:       pair,
          lastBid:          role,
          lastBidderLocked: role,
          lastDroppedOut:   null,
          lock:             true,
          canIncrease:      true
        });
      }
    });
  });
}

function out() {
  db.ref("auction").once("value", snap => {
    const a = snap.val();
    if (!a || a.result) return;

    const pair = a.activePair || {};
    if (!pair[role]) {
      alert("You are not currently in the active bidding pair.");
      return;
    }

    if (a.lastBid === role) {
      alert("You are the current highest bidder and cannot drop out.");
      return;
    }

    delete pair[role];

    db.ref("auction").update({
      activePair:     pair,
      lastDroppedOut: null
    });
  });
}

/* ================= NAVIGATION & LOGOUT ================= */
function showTab(tab) {
  if (tab === "manage" && role !== "ADMIN") tab = "live";
  const pages = {
    live:    "Live auction",
    status:  "Team status",
    players: "Sold players",
    manage:  "Team management"
  };
  Object.keys(pages).forEach(key => {
    const page = document.getElementById("page-" + key);
    if (page) page.classList.toggle("active", key === tab);
  });
  document.querySelectorAll("[data-tab]").forEach(btn => {
    const isActive = btn.dataset.tab === tab;
    btn.classList.toggle("active", isActive);
    if (btn.tagName === "BUTTON") btn.setAttribute("aria-current", isActive ? "page" : "false");
  });
  const heading = document.getElementById("pageHeading");
  if (heading) heading.textContent = pages[tab] || "EF Auction";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function logout() {
  if (!confirm("Log out of EF Auction?")) return;
  sessionStorage.removeItem("role");
  sessionStorage.removeItem("team");
  role = "";
  isLoggedIn = false;
  document.getElementById("app").style.display = "none";
  document.getElementById("loginBox").style.display = "grid";
  document.getElementById("loginUser").value = "";
  document.getElementById("loginKey").value = "";
}

/* ================= RENDER HELPERS ================= */
function updateOwnerButtons(a) {
  if (role === "ADMIN" || !role) return;
  const bidBtn = document.getElementById("bidBtn");
  const outBtn = document.getElementById("outBtn");
  if (!a) {
    if (bidBtn) bidBtn.disabled = true;
    if (outBtn) outBtn.disabled = true;
    return;
  }

  const pair = a.activePair || {};
  const participants = Object.keys(pair);
  const isInPair = Boolean(pair[role]);
  const isPairFull = participants.length >= 2;
  const isHighestBidder = a.lastBid === role;
  const isRoundOver = Boolean(a.result);

  if (bidBtn) {
    // Disable bid if: round over, locked, already highest bidder,
    // or 2 other teams are already bidding. Any team (even one that dropped out)
    // is free to bid again whenever a slot is open.
    bidBtn.disabled = Boolean(
      isRoundOver ||
      a.lock ||
      isHighestBidder ||
      a.lastBidderLocked === role ||
      (isPairFull && !isInPair)
    );
  }

  if (outBtn) {
    // Disable drop out if: round over, not in active pair, or currently the highest bidder.
    outBtn.disabled = Boolean(
      isRoundOver ||
      !isInPair ||
      isHighestBidder
    );
  }
}

function renderTeamLights() {
  const lightBox = document.getElementById("teamLights");
  if (!lightBox) return;
  lightBox.innerHTML = "";
  const active = (latestAuction && latestAuction.activePair) || {};

  TEAMS.forEach(t => {
    const isGreen = Boolean(active[t]);
    const myClass = role === t ? "myTeam" : "";
    const card = document.createElement("div");
    card.className = `card ${myClass}`;
    card.innerHTML = `
      <span class="light ${isGreen ? "green" : "red"}"></span>
      <b>${escapeHtml(t)}</b>
      ${isGreen ? "(BIDDING)" : "(OUT / FREE)"}
      ${role === t ? "⭐" : ""}
    `;
    lightBox.appendChild(card);
  });
}

function renderTeamStatus() {
  const teamsDiv = document.getElementById("teams");
  const countStat = document.getElementById("teamCountStat");
  if (countStat) countStat.textContent = String(TEAMS.length).padStart(2, "0");
  if (!teamsDiv) return;

  teamsDiv.innerHTML = "";
  if (!TEAMS.length) {
    teamsDiv.innerHTML = '<div class="empty-state">No active teams yet.</div>';
    return;
  }

  TEAMS.forEach(teamName => {
    const t = allTeamsData[teamName];
    if (!t) return;
    const maxSlots = Number.isInteger(Number(t.maxSlots)) && Number(t.maxSlots) > 0 ? Number(t.maxSlots) : 6;
    const myClass = role === teamName ? "myTeam" : "";
    const star = role === teamName ? " ⭐ MY TEAM" : "";
    const card = document.createElement("div");
    card.className = `card ${myClass}`;
    card.innerHTML = `
      <b>${escapeHtml(teamName)}</b>${star}<br>
      Purse: ₹${Number(t.purse) || 0}<br>
      Slots: ${Number(t.slots) || 0}/${maxSlots}
    `;
    teamsDiv.appendChild(card);
  });
}

function renderSoldPlayers() {
  const soldBox = document.getElementById("soldPlayers");
  if (!soldBox) return;

  const list = Object.values(latestSoldPlayers || {}).sort((a, b) => (b.time || 0) - (a.time || 0));
  soldBox.innerHTML = "";

  if (!list.length) {
    soldBox.innerHTML = '<div class="empty-state">No sold players yet. Completed sales will appear here.</div>';
    return;
  }

  list.forEach(p => {
    if (!p) return;
    const card = document.createElement("div");
    card.className = `card sold-player-card ${role === p.team ? "myPlayer" : ""}`;

    if (p.photoUrl) {
      const img = document.createElement("img");
      img.className = "sold-player-photo";
      img.src = p.photoUrl;
      img.alt = `${p.player || "Player"} Player Card`;
      img.loading = "lazy";
      img.onclick = () => openCardLightbox(p.photoUrl, `${p.player || "Player"} · ${p.team || ""} (₹${p.price ?? 0})`);
      img.onerror = () => {
        const ph = document.createElement("div");
        ph.className = "sold-player-placeholder";
        ph.textContent = "NO CARD";
        img.replaceWith(ph);
      };
      card.appendChild(img);
    } else {
      const ph = document.createElement("div");
      ph.className = "sold-player-placeholder";
      ph.textContent = "NO CARD";
      card.appendChild(ph);
    }

    const details = document.createElement("div");
    details.className = "sold-player-details";
    const name = document.createElement("b");
    name.textContent = (p.player || "Unknown player") + (role === p.team ? " ⭐ MY PLAYER" : "");
    const meta = document.createElement("span");
    meta.textContent = `Team: ${p.team || "—"} · Price: ₹${p.price ?? "—"}`;
    details.append(name, meta);
    card.appendChild(details);
    soldBox.appendChild(card);
  });
}

function renderCurrentPlayerCard(a) {
  const photoFrame = document.getElementById("playerPhotoFrame");
  if (!photoFrame) return;

  const playerLabel = (a && a.player && a.player !== "Waiting…") ? a.player : "WAITING";
  photoFrame.innerHTML = "";
  photoFrame.classList.remove("has-card");
  photoFrame.onclick = null;

  const showPlaceholder = () => {
    photoFrame.innerHTML = "";
    photoFrame.classList.remove("has-card");
    photoFrame.onclick = null;
    const ph = document.createElement("div");
    ph.className = "photo-placeholder";
    const top = document.createElement("span");
    top.textContent = playerLabel.toUpperCase();
    const bottom = document.createElement("b");
    bottom.textContent = "PLAYER CARD";
    ph.append(top, bottom);
    photoFrame.appendChild(ph);
  };

  if (a && a.playerPhotoUrl) {
    const photo = document.createElement("img");
    photo.src = a.playerPhotoUrl;
    photo.alt = `${playerLabel} Player Card`;
    photo.loading = "eager";
    photo.onerror = showPlaceholder;
    photoFrame.appendChild(photo);
    photoFrame.classList.add("has-card");
    photoFrame.onclick = () => openCardLightbox(a.playerPhotoUrl, `${playerLabel} · ₹${a.price ?? 0}`);
  } else {
    showPlaceholder();
  }
}

/* ================= FIREBASE LISTENERS ================= */

// --- Auction state ---
db.ref("auction").on("value", snap => {
  if (!snap.exists()) return;
  const a = snap.val();
  latestAuction = a;

  renderTeamLights();

  document.getElementById("playerName").innerText = a.player || "Waiting…";
  document.getElementById("price").innerText      = a.price ?? 0;
  document.getElementById("lastBid").innerText    = a.lastBid || "---";
  renderCurrentPlayerCard(a);

  updateOwnerButtons(a);

  const incBtn = document.getElementById("incBtn");
  if (role === "ADMIN" && incBtn) {
    incBtn.disabled = !a.canIncrease;
  }

  const result = document.getElementById("result");
  if (a.result) {
    result.style.display = "block";
    if (a.result.status === "SOLD") {
      result.className = "resultBox";
      result.innerHTML = `PLAYER : <b>${escapeHtml(a.player)}</b><br>SOLD TO : <b>${escapeHtml(a.result.team)}</b><br>PRICE : <b>₹${escapeHtml(a.result.price)}</b>`;
    } else {
      result.className = "resultBox unsold";
      result.innerHTML = `PLAYER : <b>${escapeHtml(a.player)}</b><br>STATUS : <b>UNSOLD</b>`;
    }
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { result.style.display = "none"; }, 5000);
  } else {
    clearTimeout(hideTimer);
    result.style.display = "none";
  }
});

// --- Announcement popup ---
db.ref("announcement").on("value", snap => {
  if (!snap.exists()) return;
  const data = snap.val() || {};
  if (!data.text) return;
  const box = document.getElementById("announcePopup");
  box.innerHTML = "<b>ADMIN:</b><br>" + escapeHtml(data.text);
  box.style.display = "block";
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { box.style.display = "none"; }, 3000);
});

// --- Teams directory & status ---
db.ref("teams").on("value", snap => {
  allTeamsData = snap.val() || {};
  TEAMS = Object.keys(allTeamsData)
    .filter(name => allTeamsData[name] && allTeamsData[name].active !== false)
    .sort();
  renderAdminTeams(allTeamsData);
  renderTeamStatus();
  renderTeamLights();
});

// --- Sold players (real-time full sync for add, undo, reset) ---
db.ref("soldPlayers").on("value", snap => {
  latestSoldPlayers = snap.val() || {};
  renderSoldPlayers();
});

// --- Auto +10 increment setting ---
db.ref("settings/autoIncrement").on("value", snap => {
  autoIncrement = snap.exists() ? Boolean(snap.val()) : true;
  updateAutoIncButton();
});

// Restore login after page refresh
window.addEventListener("DOMContentLoaded", restoreSession);
