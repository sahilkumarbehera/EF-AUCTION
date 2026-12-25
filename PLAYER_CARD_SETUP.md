# EF Auction – Team Management & Player Card Guide

## What's New & Fixed

### 1. Admin Team Management (`Manage teams` tab)
- **Dedicated Admin-only tab** in the sidebar and mobile bottom navigation (hidden from team owners).
- **Add Teams**: Create teams with a custom Team Code, Pass Key (manual or 1-click random 5-digit PIN), Starting Purse, and Squad Slots.
- **Edit Teams (Modal)**: Rename team codes (automatically updates active auction & sold-player records), update pass keys, edit current/reset purses, and adjust remaining/max squad slots.
- **Show/Hide Pass Keys**: Toggle visibility of each team's pass key directly from the directory.
- **Archive / Restore & Remove**: Archive teams to block login and hide them from standings without losing sold-player history, or permanently delete a team record.
- **Admin Pass Key**: Update the ADMIN pass key from the Team Management tab (stored in Firebase Realtime Database under `settings/adminPassword`, defaulting to `124421`).
- **Dynamic Login & Session Restore**: Newly added teams can sign in immediately and remain signed in across page refreshes. Edited passwords immediately override default passwords, and archived teams cannot sign in.

### 2. Fixed Player Card System
- **No Firebase Storage / Blaze Plan Required**: Uploaded Player Card images are automatically resized and compressed in the browser (max 640px edge, JPEG) and stored directly in Firebase Realtime Database (`auction/playerPhotoUrl` and `soldPlayers`). This eliminates `storage/unknown`, CORS, and Spark-plan billing errors on both `localhost` and deployed sites.
- **Direct Image URL Support**: Admin can also paste a direct `https://` image URL instead of uploading a file.
- **Mobile Gallery Fix**: Removed `capture="environment"` from the file input so mobile devices allow selecting screenshots from the Photo Gallery.
- **Atomic Next Player + Card**: Selecting a card before clicking **Next player** attaches it immediately with the new player.
- **Clear Card Button**: Remove a selected preview or clear the live player's card with one click.
- **Fixed Sold Players Thumbnails**: Fixed the CSS class bug (`sold-player-photo`) and switched Sold Players to a live `value` listener so **Undo last sold** and **Reset auction** sync immediately to all connected owners.
- **Undo Preserves Cards**: `lastSold` now retains `photoUrl`, so undoing a sale restores the Player Card.
- **Full-Size Lightbox**: Click any Player Card (live or sold) to inspect it in a full-size modal.

## Security Note
This app uses client-side pass keys stored in Firebase Realtime Database for compatibility with the existing setup. Do not reuse personal passwords. For a public production deployment, migrate authentication to Firebase Authentication and enforce Database Security Rules.

## Files to Replace
Replace `index.html`, `style.css`, and `app.js` in your project directory (keep `package.json` and `package-lock.json`).
