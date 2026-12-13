# Coms – chat și apeluri pentru grupuri mici, pe serverul tău

Chat text, apeluri vocale/video 1-la-1, apeluri de grup (canale vocale) și partajare ecran.
Merge pe **Windows** și **Linux** (aplicație desktop Electron) și, bonus, direct din browser.

```
coms/
├── server/    ← serverul (Node.js): chat, prezență, semnalizare WebRTC
└── client/    ← aplicația desktop (Electron)
```

Vocea, video-ul și ecranul merg **direct între participanți** (peer-to-peer, WebRTC).
Serverul doar îi pune în legătură și ține chatul. De aceea e nevoie de foarte puține resurse pe server.

---

## 1. Pornește serverul

Ai nevoie de [Node.js](https://nodejs.org) 18+ pe calculatorul/VPS-ul care ține serverul.

```powershell
cd server
npm install
npm start
```

Serverul ascultă pe portul **3000**. La prima pornire creează `server/config.json`, unde poți schimba:

| Câmp | Ce face |
|---|---|
| `port` | portul (implicit 3000) |
| `password` | parolă pentru a intra pe server (gol = fără parolă) |
| `serverName` | numele afișat în aplicație |
| `textChannels` / `voiceChannels` | lista de canale (`id` + `name`) |

Mesajele se salvează în `server/data.json` (ultimele 300 per canal).

### Ca prietenii să se poată conecta din alte rețele
- **Pe un VPS** (recomandat): rulează serverul acolo și deschide portul 3000 în firewall.
- **De acasă**: fă port forwarding pe router pentru portul 3000 (TCP) către PC-ul tău și dă-le IP-ul tău public.
- Pe Linux îl poți ține pornit permanent cu `pm2` sau un serviciu systemd.

## 2. Aplicația desktop

### Windows
În `client/dist/` sunt deja construite:
- `Coms Setup 1.0.0.exe` – installer
- `Coms 1.0.0.exe` – versiune portabilă (fără instalare)

Windows SmartScreen poate avertiza („aplicație nesemnată”) → *More info → Run anyway*.

### Linux – fără terminal
Pentru utilizator sunt două variante, ambele doar cu click:

- **`Coms-1.0.0.AppImage`** (orice distro): are tot ce îi trebuie înăuntru, nu instalează nimic.
  Click dreapta → *Properties → Permissions →* bifează „Allow executing as program”, apoi dublu-click.
  La prima pornire se adaugă singur în meniul de aplicații, cu iconiță.
- **`coms_1.0.0_amd64.deb`** (Ubuntu/Debian/Mint): dublu-click → se deschide App Center / Software Manager → *Install*.
  Dependențele se instalează automat.
- **`Coms-…-x86_64.flatpak`** (**Bazzite**, SteamOS, Fedora Silverblue/Kinoite și alte sisteme „imutabile”,
  dar merge pe orice Linux cu Flatpak): dublu-click → se deschide **Discover** (sau GNOME Software) → *Install*.
  Baza de care are nevoie (Electron BaseApp) se descarcă automat de pe Flathub.
  Pe aceste sisteme `.deb` nu merge deloc.

**De unde iei fișierele:** pachetele Linux nu se pot construi pe Windows. Varianta fără terminal:
pune proiectul pe GitHub, iar `.github/workflows/build.yml` le construiește automat pe serverele GitHub
(tab-ul *Actions → Build Coms → Run workflow*, apoi descarci `coms-linux` de la *Artifacts*).
Alternativ, pe un calculator cu Linux: `cd client && npm install && npm run dist:linux`.

### Rulare din sursă (pentru dezvoltare)
```powershell
cd client
npm install
npm start
```

### Din browser
Serverul servește și versiunea web: deschide `http://IP-SERVER:3000`.
Atenție: browserele permit microfon/cameră doar pe `https://` sau `localhost`, așa că pentru acces de la distanță din browser ai nevoie de HTTPS (ex. un reverse proxy Caddy/nginx). Aplicația desktop nu are această limitare.

## 3. Folosire

1. La pornire scrii **numele** și **adresa serverului**, ex. `ws://203.0.113.5:3000` (cu HTTPS: `wss://domeniu.ro`).
2. **Canale text** (`# general`) – chat, cu link-uri, `**bold**`, `*italic*`, `` `cod` ``.
3. **Canale vocale** (🔊 Lounge) – click și ești în apelul de grup.
4. **Apel privat** – în lista de membri din dreapta, butonul 📞 (sau click pe nume → *Apelează*). În timpul unui apel privat, același buton *adaugă* încă o persoană în apel.
5. În apel: microfon, căști (deafen), cameră, **partajare ecran** (alegi ecranul/fereastra, calitatea până la 1080p60/1440p și, pe Windows, sunetul sistemului).
6. Click pe un tile = îl mărești; dublu-click sau butonul din colț = ecran complet.
7. Click dreapta pe cineva din apel = volum individual.
8. Scurtături: `Ctrl+Shift+M` mute, `Ctrl+Shift+D` deafen. `F12` = DevTools.

Setările (⚙️ jos-stânga): microfon, difuzoare, cameră, suprimare zgomot, test microfon, server TURN.

## Limitări de știut

- **Grupuri mici**: fiecare participant trimite media la fiecare alt participant (mesh). Merge bine până la ~6–8 persoane cu voce; cu mulți cu camera/ecran pornit simultan crește consumul de upload.
- **NAT strict**: în ~10–15% din rețele (unele rețele mobile/corporate) conexiunea directă eșuează. Soluția: un server **TURN** (ex. [coturn](https://github.com/coturn/coturn) pe același VPS), apoi îl pui în Setări → Rețea.
- **Sunetul la screen share** se poate captura doar pe Windows; pe Linux se partajează doar imaginea.
- **Linux Wayland**: partajarea ecranului trece prin dialogul de sistem (PipeWire/xdg-desktop-portal). Pe X11 merge selectorul aplicației.
- Fără conturi: oricine știe adresa (și parola, dacă ai pus una) poate intra. Pune o parolă în `config.json` dacă serverul e public.

## Notă

Coms este un proiect independent. Nu este afiliat, sponsorizat sau aprobat de Discord Inc., Slack, TeamSpeak ori alți producători de aplicații de comunicare. Toate numele de produse menționate aparțin proprietarilor lor.
