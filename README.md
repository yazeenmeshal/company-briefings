# Tiki-Taka Talks: company briefing videos

HR uploads a policy, news item or notice. Two animated colleagues, **Smriti** and **Rohit**, talk about it in an office lounge, with speech bubbles and voices, in **under one minute**.

- **Employees** open the website, pick a video and press Play.
- **HR** clicks **HR sign in** and then:
  1. uploads a PDF, Word (.docx), TXT or HTML file, or pastes text
  2. clicks **Write the conversation**: the server picks the file's key sentences and turns them into a short dialogue
  3. checks and edits the lines, previews, and publishes
- It runs on Node.js 18 or newer. There is no database and no npm packages are needed. Videos are stored in `data/briefings.json`.
- **Everything is free.** No paid services, API keys or subscriptions are used, and no document text leaves your server.

## 1. Try it on a Mac

1. Install Node.js (LTS) from nodejs.org.
2. Open Terminal and run:
   ```
   cd ~/Downloads/company-briefings
   ADMIN_PASSWORD=hr123 node server.js
   ```
3. Open http://localhost:3000 in Chrome, click **HR sign in**, enter `hr123`, and make a video.

On Windows (PowerShell):
```
cd $HOME\Downloads\company-briefings
$env:ADMIN_PASSWORD="hr123"; node server.js
```

## 2. How the script is written

When HR clicks **Write the conversation**, the server (in `server.js`) reads the file text, skips headings, picks the four most useful sentences (dates, numbers, deadlines, who it applies to, what to do) and frames them as Smriti's questions and Rohit's answers, staying under one minute. HR should read the lines and edit them so the chat flows naturally.

## 3. Download a video as MP4

Every video has a **⬇ Download MP4** button. It records the scene with both voices and downloads a file you can post on Teams, email or WhatsApp. It takes about as long as the video itself, so keep the tab open and visible while it records.

It only uses free tools:

| What | Mac | Linux server | Windows server |
|---|---|---|---|
| Voices | Built in (`say`), nothing to install | `sudo apt install espeak-ng` | Install espeak-ng from github.com/espeak-ng/espeak-ng/releases |
| MP4 conversion (FFmpeg) | Recommended: install Homebrew (brew.sh), then `brew install ffmpeg` | `sudo apt install ffmpeg` | Download from ffmpeg.org and add it to PATH |

When the server starts, it prints what it found, for example:
`MP4 export voices: macOS say · FFmpeg: found`

- **With FFmpeg** you always get a standard MP4 (H.264 + AAC) that plays on phones, WhatsApp, Teams and PowerPoint.
- **Without FFmpeg**, Chrome on a Mac usually records MP4 directly. Otherwise you get a WebM file, which plays in Chrome and VLC but not on iPhones.

**Choosing the export voices.** On a Mac the server picks a female voice for Smriti and a male voice for Rohit, preferring the Indian English voices (Isha, Rishi). For better voices, download them in System Settings → Accessibility → Spoken Content → System Voice → Manage Voices, then restart the server. To choose exact voices, add for example `EXPORT_VOICE_A="Isha" EXPORT_VOICE_B="Rishi"` to the start command. Run `say -v ?` in Terminal to list voice names. On Linux, espeak-ng voices are clear but sound robotic.

## 4. Your logo and branding

- **Logo:** save your logo as `public/logo.png` (a PNG with a transparent background works best). It appears in the top-right corner of every video. Without it, the company name is shown in text.
- **Names and text:** set these when starting the server (see the table below): `COMPANY_NAME`, `SERIES_TITLE`, `HOST_A_NAME`, `HOST_B_NAME`, `FOOTER_TEXT`.

Example:
```
ADMIN_PASSWORD=hr123 COMPANY_NAME="Harrisons Malayalam Limited" FOOTER_TEXT="An RPG Company" node server.js
```

## 5. All settings

| Setting | Required | What it does |
|---|---|---|
| `ADMIN_PASSWORD` | Yes | Password HR uses to make, publish and delete videos. |
| `VIEW_PASSWORD` | No | If set, employees must enter it before watching. Leave empty when the site is only reachable inside the company network. |
| `COMPANY_NAME` | No | Shown in the corner when there is no `logo.png`.  |
| `SERIES_TITLE` | No | Text on the brown tag. Default `Tiki-Taka Talks!!`. |
| `HOST_A_NAME` | No | The colleague who asks questions. Default `Smriti`. |
| `HOST_B_NAME` | No | The colleague who explains. Default `Rohit`. |
| `FOOTER_TEXT` | No | Line along the bottom, e.g. `An RPG Company`. |
| `EXPORT_VOICE_A` | No | Voice for Smriti in MP4 exports (Mac `say` name or espeak-ng voice). |
| `EXPORT_VOICE_B` | No | Voice for Rohit in MP4 exports. |
| `SESSION_SECRET` | Recommended | Any long random text. Keeps people signed in after a restart. |
| `DATA_DIR` | No | Folder where videos are saved. Must be on persistent storage. Default `./data`. |
| `PORT` | No | Default 3000. |
| `HTTPS` | No | Set to `1` if the site is served over HTTPS without a proxy header. |

## 6. Putting it online for the company

**A. Company server or VM (intranet)**
1. Copy this folder to the server and install Node.js 18+.
2. Run it as a service, e.g. with pm2: `npm i -g pm2`, then start `server.js` with the settings above as environment variables, and run `pm2 save`.
3. Put it behind your web server (IIS, Nginx or Apache) with HTTPS, e.g. `https://talks.yourcompany.com`.

**B. Docker** (optional; add `the included Dockerfile already installs FFmpeg and espeak-ng; Docker Engine on a Linux server is free, but Docker Desktop needs a paid licence at companies with 250+ employees)
```
docker build -t tiki-taka-talks .
docker run -d -p 3000:3000 -v talks-data:/app/data \
  -e ADMIN_PASSWORD=... -e SESSION_SECRET=... tiki-taka-talks
```

**C. Cloud host (Render, Railway, Azure App Service, etc.)**
Create a Node web service with start command `node server.js`, add the settings as environment variables, and attach a persistent disk for `DATA_DIR`. If the site is reachable from the internet, set `VIEW_PASSWORD`.

**D. Render (free plan)**
1. Push this project to GitHub.
2. On render.com: **New → Web Service**, connect the GitHub repository, choose **Docker** as the language and **Free** as the instance type.
3. Add environment variables: `ADMIN_PASSWORD`, `SESSION_SECRET`, `COMPANY_NAME`, `SERIES_TITLE`, `FOOTER_TEXT`.
4. Deploy. The address looks like `https://tiki-taka-tv.onrender.com`.

Free plan limits:
- The site sleeps after 15 minutes without visitors, and the first visit after that takes up to a minute.
- Files saved on the server are wiped when it sleeps or redeploys, so **videos published on the live site disappear**. To keep videos permanently, publish them on your own computer, copy `data/briefings.json` over `seed/briefings.json`, and push to GitHub. Seed videos load every time the site starts.
- MP4 conversion is slow on the free plan. Chrome on a Mac usually records MP4 directly and skips it.

**Microsoft Teams:** in any channel click **+** → **Website** and paste the site address.

## 7. Things to know

- **Length:** scripts are kept to 125 words or fewer (about 55 seconds). The editor shows the running time and turns red above one minute.
- **Voices** come from each viewer's browser. Chrome and Edge include Indian English voices. The site picks a female voice for Smriti and a male voice for Rohit automatically, and viewers can change them. On a Mac, better voices can be downloaded in System Settings → Accessibility → Spoken Content → System Voice → Manage Voices.
- **PDF and Word reading** uses pdf.js and mammoth.js from a public CDN. If your network blocks CDNs, download these into `public/vendor/`:
  - `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js`
  - `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`
  - `https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js`
- **Scanned PDFs and images** have no readable text. Paste the text instead.
- **Backups:** back up the `data` folder.
- **Security:** the HR password is checked on the server, attempts are rate limited, and sign-ins use signed, HTTP-only cookies. For single sign-on, put the site behind your identity provider (Azure App Service authentication, Cloudflare Access or your reverse proxy).

## 8. Files

```
server.js          web server, API and script writer (no dependencies)
public/index.html  the website: lounge scene, characters, player, HR studio
public/logo.png    optional: your logo
public/vendor/     optional: local copies of the PDF/Word reader libraries
data/              created automatically; holds briefings.json
seed/briefings.json  videos that load at every start (for free hosts)
Dockerfile         for Docker hosting
.env.example       list of settings
```

## API (for developers)

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/me` | anyone | branding, host names, role, export tools found |
| POST | `/api/login` | anyone | `{password}` → sets session cookie |
| POST | `/api/logout` | anyone | clears session |
| POST | `/api/script` | HR | `{text, title}` → `{title, lines:[{s:"A"/"B", t}]}` |
| POST | `/api/tts` | viewers | `{text, speaker, rate}` → WAV audio of one line |
| POST | `/api/convert` | viewers | recorded video → MP4 (needs FFmpeg) |
| GET | `/api/briefings` | viewers | list of videos |
| POST | `/api/briefings` | HR | create `{title, category, script, voiceA, voiceB, rate}` |
| DELETE | `/api/briefings/:id` | HR | delete |
