const firebaseConfig = {
  apiKey: "AIzaSyDI90juhgTmNBv_lTcCkImhe4GfNlef6YQ",
  authDomain: "auction-auction-d049a.firebaseapp.com",
  databaseURL: "https://auction-auction-d049a-default-rtdb.asia-southeast1.firebasedatabase.app/",
  projectId: "auction-auction-d049a",
  storageBucket: "auction-auction-d049a.firebasestorage.app",
  messagingSenderId: "150739598900",
  appId: "1:150739598900:web:63874caa1fe7f74bf85461"
};

// Initialize Firebase using the global 'firebase' object 
// created by the compat scripts in your HTML
// This will WORK with your current HTML
firebase.initializeApp(firebaseConfig);
const db = firebase.database();

/* ================= LOGIN & OTHER FUNCTIONS ================= */
// Your handleLogin(), bid(), etc., follow below...

/* ================= REST OF YOUR CODE ================= */
// Your handleLogin, bid, etc. functions go here...

// Note: Analytics is removed because it often causes issues in local testing 
// and isn't needed for your auction to work.

/* ================= THE REST OF YOUR CODE ================= */
// Keep your handleLogin(), bid(), and other functions here...
// Just make sure they don't have "import" or "export" at the top!

// Initialize Firebase
// const app = initializeApp(firebaseConfig);
// const analytics = getAnalytics(app);

/* ================= SOUND EFFECTS ================= */
const kbcWin  = new Audio("https://assets.mixkit.co/active_storage/sfx/2019/2019-preview.mp3");
const kbcLose = new Audio("https://assets.mixkit.co/active_storage/sfx/2020/2020-preview.mp3");
kbcWin.volume  = 0.9;
kbcLose.volume = 0.9;

/* ================= GLOBALS ================= */
const TEAMS = ["SHP", "DGT", "BV", "VE", "BCC", "SA"];

// BUG FIX: isLoggedIn was assigned but never declared — added explicit declaration.
let role       = "";
let isLoggedIn = false;
let hideTimer  = null;

const ADMIN_PASSWORD  = "124421";
const OWNER_PASSWORDS = {
  "SHP": "26786",
  "DGT":  "26202",
  "BV":  "26914",
  "VE":  "26731",
  "BCC": "26983",
  "SA": "26500",
};

/* ================= LOGIN / SESSION ================= */
// sessionStorage keeps the login for refreshes in the same browser tab.
// Passwords are never stored; only the authenticated role/team is restored.
function showAuthenticatedUI() {
  document.getElementById("loginBox").style.display = "none";
  document.getElementById("app").style.display = "block";

  const adminPanel = document.getElementById("adminPanel");
  const ownerPanel = document.getElementById("ownerPanel");
  const ownerHeader = document.getElementById("ownerHeader");
  const bottomNav = document.getElementById("bottomNav");

  if (role === "ADMIN") {
    adminPanel.style.display = "block";
    ownerPanel.style.display = "none";
    ownerHeader.style.display = "none";
    bottomNav.style.display = "none";
  } else {
    adminPanel.style.display = "none";
    ownerPanel.style.display = "block";
    ownerHeader.style.display = "block";
    bottomNav.style.display = "flex";
    document.getElementById("ownerTeam").innerText = role;
    showTab("live");
  }
}

async function restoreSession() {
  const savedRole = sessionStorage.getItem("role");
  const savedTeam = sessionStorage.getItem("team");

  if (savedRole === "ADMIN") {
    role = "ADMIN";
  } else if (savedRole === "OWNER" && TEAMS.includes(savedTeam)) {
    role = savedTeam;
  } else {
    // Discard incomplete or invalid session data and show the login screen.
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
      if (!teamsSnap.exists()) initTeams();
    }
  } catch (error) {
    console.error("Could not restore auction session:", error);
  }
}

async function handleLogin() {
  const u = document.getElementById("loginUser").value.trim().toUpperCase();
  const k = document.getElementById("loginKey").value.trim();

  if (u === "ADMIN") {
    if (k !== ADMIN_PASSWORD) {
      alert("Wrong ADMIN password");
      return;
    }
    role       = "ADMIN";
    isLoggedIn = true;
    sessionStorage.setItem("role", "ADMIN");

    showAuthenticatedUI();
    // Migrate legacy team IDs before initializing or displaying current data.
    await migrateLegacyTeamNames();
    const teamsSnap = await db.ref("teams").once("value");
    if (!teamsSnap.exists()) initTeams();
    return;
  }

  if (TEAMS.includes(u)) {
    if (OWNER_PASSWORDS[u] !== k) {
      alert("Wrong owner password");
      return;
    }
    role       = u;
    isLoggedIn = true;
    sessionStorage.setItem("role", "OWNER");
    sessionStorage.setItem("team", u);

    showAuthenticatedUI();
    await migrateLegacyTeamNames();
    return;
  }

  alert("Invalid Login");
}

/* ================= LEGACY TEAM NAME MIGRATION ================= */
// Mapping follows the order of the requested new team names:
// AG -> DGT, LIT -> VE, LS -> BCC, CM -> SA.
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
    // If both records exist, keep the legacy record untouched rather than
    // risk overwriting or deleting either team's purse/slot data.
  });

  const remapTeam = value => LEGACY_TEAM_MAP[value] || value;
  const auction = root.auction || {};
  if (auction.lastBid) updates["auction/lastBid"] = remapTeam(auction.lastBid);
  if (auction.result && auction.result.team) updates["auction/result/team"] = remapTeam(auction.result.team);
  if (auction.lastSold && auction.lastSold.team) updates["auction/lastSold/team"] = remapTeam(auction.lastSold.team);
  if (auction.activePair && typeof auction.activePair === "object") {
    const pair = {};
    Object.entries(auction.activePair).forEach(([team, active]) => pair[remapTeam(team)] = active);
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
function initTeams() {
  TEAMS.forEach(t => {
    db.ref("teams/" + t).set({ purse: 1200, slots: 6 });
  });
}

/* ================= ADMIN FUNCTIONS ================= */
function nextPlayer() {
  const bp = parseInt(document.getElementById("basePrice").value) || 50;

  db.ref("auction/result").remove();
  db.ref("announcement").remove();

  db.ref("auction").set({
    player:           document.getElementById("playerInput").value || "Unknown",
    price:            bp,
    lastBid:          "-",
    lock:             false,
    activePair:       {},
    lastBidderLocked: null,
    canIncrease:      false,
    result:           null
  });
}

function increasePrice() {
  db.ref("auction").transaction(a => {
    if (!a)               return a;
    if (!a.canIncrease)   return a;
    if (a.price >= 1200)  return a;

    a.price += 10;
    // We clear the lastBidderLocked so that the person who DIDN'T just bid 
    // can now bid again at the new price.
    a.lastBidderLocked = null; 
    a.canIncrease      = false;
    a.lock             = false; 
    return a;
  });
}


function sold() {
  db.ref("auction").once("value", snap => {
    const a = snap.val();
    if (!a || a.lastBid === "-") return;

    db.ref("teams/" + a.lastBid).transaction(t => {
      if (!t || t.purse < a.price || t.slots <= 0) return t;
      t.purse -= a.price;
      t.slots--;
      return t;
    });

    db.ref("auction").update({
      result: {
        status: "SOLD",
        team:   a.lastBid,
        price:  a.price
      },
      lastSold: {
        player: a.player,
        team:   a.lastBid,
        price:  a.price
      },
      activePair: {},
      lock: true
    });

    kbcWin.currentTime = 0;
    kbcWin.play();

    db.ref("soldPlayers").push({
      player: a.player,
      team:   a.lastBid,
      price:  a.price,
      time:   Date.now()
    });
  });
}

function unsold() {
  db.ref("auction").update({
    result:     { status: "UNSOLD" },
    activePair: {},
    lock:       true
  });

  kbcLose.currentTime = 0;
  kbcLose.play();
}

function undoSold() {
  if (!confirm("Undo last SOLD player?")) return;

  db.ref("auction/lastSold").once("value", snap => {
    if (!snap.exists()) {
      alert("Nothing to undo");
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
      player:      ls.player,
      price:       ls.price,
      lastBid:     "-",
      lock:        false,
      activePair:  {},
      result:      null,
      lastSold:    null,
      canIncrease: false   // BUG FIX: reset so +10 is disabled until next bid
    });

    alert("UNDO successful");
  });
}

function resetAuction() {
  if (!confirm("Are you sure you want to RESET the entire auction?")) return;

  const soldBox = document.getElementById("soldPlayers");
  if (soldBox) soldBox.innerHTML = "";

  db.ref("soldPlayers").remove();

  TEAMS.forEach(t => {
    db.ref("teams/" + t).set({ purse: 1200, slots: 6 });
  });

  db.ref("auction").set({
    player:           "Waiting…",
    price:            0,
    lastBid:          "-",
    lock:             true,
    activePair:       {},
    lastBidderLocked: null,
    result:           null
  });

  db.ref("announcement").remove();
  alert("Auction RESET successful");
}

function announce(msg) {
  db.ref("announcement").set({ text: msg, time: Date.now() });
}

/* ================= OWNER FUNCTIONS ================= */
function bid() {
  db.ref("auction").once("value", snap => {
    const a = snap.val();
    if (!a || a.lock) return; // Button should be disabled anyway, but safe-guarding

    // Prevent the SAME person from bidding twice in a row
    if (a.lastBid === role) {
      alert("You are the current highest bidder!");
      return;
    }

    db.ref("teams/" + role).once("value", ts => {
      const t = ts.val();
      if (!t || t.purse < a.price || t.slots <= 0) {
        alert("Not enough purse or slots");
        return;
      }

      let pair = a.activePair || {};
      const participants = Object.keys(pair);

      // LOGIC: If there are already 2 people bidding and YOU aren't one of them, block you.
      if (participants.length >= 2 && !pair[role]) {
        alert("Bidding limit reached (2 owners max). Wait for someone to drop out!");
        return;
      }

      // Add current user to the active pair
      pair[role] = true;

      db.ref("auction").update({
        activePair:  pair,
        lastBid:     role,
        lastBidderLocked: role, // Lock the current bidder
        lock:        true,      // Lock the UI until Admin clicks +10
        canIncrease: true
      });
    });
  });
}
function out() {
  // This removes the user from the activePair in Firebase
  db.ref("auction/activePair/" + role).remove();
  alert("You have dropped out of this player's bidding.");
}

/* ================= OWNER TAB SWITCHING ================= */
function showTab(tab) {
  document.getElementById("teamLights").style.display   = "none";
  document.getElementById("teams").style.display        = "none";
  document.getElementById("soldPlayers").style.display  = "none";

  if (tab === "live")    document.getElementById("teamLights").style.display  = "block";
  if (tab === "status")  document.getElementById("teams").style.display       = "block";
  if (tab === "players") document.getElementById("soldPlayers").style.display = "block";

  // BUG FIX: .active class was never applied — active tab was never highlighted.
  document.querySelectorAll("#bottomNav button").forEach(btn => {
    btn.classList.remove("active");
  });
  const tabMap = { live: 0, status: 1, players: 2 };
  const idx = tabMap[tab];
  if (idx !== undefined) {
    document.querySelectorAll("#bottomNav button")[idx].classList.add("active");
  }
}

/* ================= FIREBASE LISTENERS ================= */

// --- Auction state ---
db.ref("auction").on("value", snap => {
  if (!snap.exists()) return;
  const a = snap.val();

  // Update live bidding lights
  const lightBox = document.getElementById("teamLights");
  if (lightBox) {
    lightBox.innerHTML = "";
    const active = a.activePair || {};

    TEAMS.forEach(t => {
      const isGreen = active[t];
      const myClass = (role === t) ? "myTeam" : "";
      lightBox.innerHTML += `
        <div class="card ${myClass}">
          <span class="light ${isGreen ? "green" : "red"}"></span>
          <b>${t}</b>
          ${isGreen ? "(BIDDING)" : "(OUT / FREE)"}
          ${role === t ? "⭐" : ""}
        </div>
      `;
    });
  }

  // BUG FIX: these updates were trapped inside the if(lightBox) block,
  // meaning they only ran when lightBox existed. Moved outside so they
  // always execute when auction state changes.
  document.getElementById("playerName").innerText = a.player;
  document.getElementById("price").innerText      = a.price;
  document.getElementById("lastBid").innerText    = a.lastBid;

  const bidBtn = document.getElementById("bidBtn");
  if (role !== "ADMIN" && bidBtn) {
    bidBtn.disabled = a.lock || a.lastBidderLocked === role;
  }

  const incBtn = document.getElementById("incBtn");
  if (role === "ADMIN" && incBtn) {
    incBtn.disabled = !a.canIncrease;
  }

  const result = document.getElementById("result");
  if (a.result) {
    result.style.display = "block";
    if (a.result.status === "SOLD") {
      result.className = "resultBox";
      result.innerHTML = `PLAYER : <b>${a.player}</b><br>SOLD TO : <b>${a.result.team}</b><br>PRICE : <b>${a.result.price}</b>`;
    } else {
      result.className = "resultBox unsold";
      result.innerHTML = `PLAYER : <b>${a.player}</b><br>STATUS : <b>UNSOLD</b>`;
    }
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => result.style.display = "none", 5000);
  } else {
    // BUG FIX: when nextPlayer() sets result:null, hide the result box immediately.
    clearTimeout(hideTimer);
    result.style.display = "none";
  }
});

// --- Announcement popup ---
db.ref("announcement").on("value", snap => {
  if (!snap.exists()) return;
  const box = document.getElementById("announcePopup");
  box.innerHTML      = "<b>ADMIN:</b><br>" + snap.val().text;
  box.style.display  = "block";
  setTimeout(() => box.style.display = "none", 3000);
});

// --- Team status cards ---
db.ref("teams").on("value", snap => {
  const teamsDiv = document.getElementById("teams");
  teamsDiv.innerHTML = "";

  TEAMS.forEach(teamName => {
    const t = snap.child(teamName).val();
    if (!t) return;
    const myClass = (role === teamName) ? "myTeam" : "";
    const star = (role === teamName) ? " ⭐ MY TEAM" : "";
    teamsDiv.innerHTML += `
      <div class="card ${myClass}">
        <b>${teamName}</b>${star}<br>
        Purse: ${t.purse}<br>
        Slots: ${t.slots}/6
      </div>
    `;
  });
});

// --- Sold players list ---
window.addEventListener("load", () => {
  const soldBox = document.getElementById("soldPlayers");
  if (!soldBox) {
    console.error("soldPlayers div not found");
    return;
  }

  db.ref("soldPlayers").on("child_added", snap => {
    const p       = snap.val();
    const myClass = (role === p.team) ? "myPlayer" : "";
    const tag     = (role === p.team) ? " ⭐ MY PLAYER" : "";

    const div       = document.createElement("div");
    div.className   = `card ${myClass}`;
    div.innerHTML   = `
      <b>${p.player}</b>${tag}<br>
      Team: ${p.team}<br>
      Price: ${p.price}
    `;
    soldBox.prepend(div);
  });
});


// Restore the current tab's login after a page refresh.
window.addEventListener("DOMContentLoaded", restoreSession);
