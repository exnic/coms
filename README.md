# Coms – chat and calls for small groups, on your own server

Text chat, direct messages, file sharing, 1-on-1 voice/video calls, group calls (voice rooms) and screen sharing.
Runs on **Windows** and **Linux** (Electron desktop app) and, as a bonus, straight from the browser.

```
coms/
├── server/    ← the server (Node.js): chat, presence, files, WebRTC signaling
└── client/    ← the desktop app (Electron)
```

Voice, video and screen sharing go **directly between participants** (peer-to-peer, WebRTC).
The server only connects them and keeps the chat, so it needs very few resources.

---

## 1. Start the server

You need [Node.js](https://nodejs.org) 18+ on the computer/VPS that hosts the server.

```powershell
cd server
npm install
npm start
```

The server listens on port **3000**. On first start it creates `server/config.json`, where you can change:

| Field | What it does |
|---|---|
| `port` | the port (default 3000) |
| `password` | password needed to join the server (empty = no password) |
| `serverName` | the name shown in the app |
| `admins` | administrators, by name, e.g. `["Leo"]` (see below) |
| `textChannels` / `voiceChannels` | the channel lists (`id` + `name`); can also be edited from the app |
| `maxFileMB` / `maxStorageMB` | max size of one file / total storage for files |

Messages are saved in `server/data.json` (the last 300 per channel), files in `server/uploads/`.
When the file storage is full, the oldest files are deleted to make room (the messages stay, marked as expired).

### Letting friends connect from other networks
- **On a VPS** (recommended): run the server there and open port 3000 in the firewall.
- **From home**: forward port 3000 (TCP) on your router to your PC and give them your public IP,
  or use a tunnel/VPN instead of opening a port.
- On Linux you can keep it running with `pm2` or a systemd service.

### Administration
Put your name in `admins` in `config.json` and restart the server. The name must be claimed by your app
(it is claimed automatically the first time you connect with version 1.1+).
In the app you then get **Settings → Server administration**:
- everyone who has ever joined the server, online and offline, with the last time and address they connected from;
- **Disconnect**, **Block** (by name, by app and optionally by address), **Unblock**, **Remove from the list**;
- **Change the server password**;
- an alert when someone joins for the first time.

## 2. The desktop app

Download it from [Releases](https://github.com/exnic/coms/releases).

### Windows
- `Coms-Setup-<version>.exe` – installer (**recommended: it updates itself**)
- `Coms-Portable-<version>.exe` – portable version (no installation, no automatic updates)

Windows SmartScreen may warn about an unsigned app → *More info → Run anyway*.

### Linux – no terminal needed
- **`Coms-<version>.AppImage`** (any distro, **updates itself**): has everything inside, installs nothing.
  Right-click → *Properties → Permissions →* tick "Allow executing as program", then double-click.
  On first start it adds itself to the applications menu, with an icon.
- **`coms_<version>_amd64.deb`** (Ubuntu/Debian/Mint, **updates itself** from 1.1.4): double-click → App Center / Software Manager opens → *Install*.
  Dependencies are installed automatically.
- **`Coms-<version>-x86_64.flatpak`** (**Bazzite**, SteamOS, Fedora Silverblue/Kinoite and other "immutable" systems,
  but works on any Linux with Flatpak): double-click → **Discover** (or GNOME Software) opens → *Install*.
  The base it needs (Electron BaseApp) is downloaded automatically from Flathub.
  The `.deb` does not work at all on these systems.

### Automatic updates
The installed Windows version, the AppImage and the `.deb` package check GitHub Releases at startup and every 4 hours,
download new versions in the background and offer **Restart now** (Windows and AppImage also install when you close the app).
With the `.deb`, the system asks for your password when you press **Restart now**. Flatpak is updated through Discover / GNOME Software.
You can also check from **Settings → App → Check for updates**.

### Building
The Linux packages cannot be built on Windows. `.github/workflows/build.yml` builds everything automatically on GitHub
(*Actions → Build Coms → Run workflow*, or on every `v*` tag).
On a Linux computer: `cd client && npm install && npm run dist:linux`.

### Running from source (development)
```powershell
cd client
npm install
npm start
```

### From the browser
The server also serves the web version: open `http://SERVER-IP:3000`.
Note: browsers only allow the microphone/camera on `https://` or `localhost`, so for remote access from a browser
you need HTTPS (e.g. a Caddy/nginx reverse proxy). The desktop app does not have this limitation.

## 3. Using it

1. On start you enter your **name**, the **server address**, e.g. `ws://203.0.113.5:3000` (with HTTPS: `wss://example.com`), and the password, if any.
2. **Text channels** (`# general`) – chat with links, `**bold**`, `*italic*`, `` `code` ``, mentions (`@name`, `@everyone`) and files (button, paste or drag and drop).
3. **Direct messages** – click someone → *Send message*.
4. **Voice rooms** (🔊 Lounge) – click and you are in the group call. Create, rename or delete channels and rooms with **+** and the edit button.
5. **Private call** – the 📞 button in the member list on the right (or click a name → *Call*). During a private call the same button *adds* another person.
6. In a call: microphone, deafen, camera, **screen sharing** (pick a screen/window, quality up to 1080p60/1440p and, on Windows, system sound).
7. Click a person: individual volume (0–200%) and *Mute for me*.
8. Click your name in the bottom-left corner: status (**Online / Away / Do not disturb**) and muting notifications. The bell at the top mutes a single conversation.
9. Shortcuts: `Ctrl+Shift+M` mute, `Ctrl+Shift+D` deafen. `F12` = DevTools.

Settings (⚙️ bottom-left): microphone, speakers, camera, noise suppression, mic test, notifications, TURN server.

## Limitations

- **Small groups**: every participant sends media to every other participant (mesh). Works well up to ~6–8 people on voice; with many cameras/screens on at once, upload usage grows.
- **Strict NAT**: in ~10–15% of networks (some mobile/corporate networks) the direct connection fails. The fix: a **TURN** server (e.g. [coturn](https://github.com/coturn/coturn) on the same VPS), then add it in Settings → Network.
- **Screen share audio** can only be captured on Windows; on Linux only the picture is shared.
- **Linux Wayland**: screen sharing goes through the system dialog (PipeWire/xdg-desktop-portal). On X11 the app's own picker is used.
- Anyone who knows the address (and the password, if you set one) can join. Set a password in `config.json` if the server is public, and keep an eye on the administration panel.

## Note

Coms is an independent project. It is not affiliated with, sponsored or endorsed by Discord Inc., Slack, TeamSpeak or any other maker of communication apps. All product names mentioned belong to their respective owners.
