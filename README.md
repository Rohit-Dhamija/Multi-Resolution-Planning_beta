# Multi-Resolution Planning

**Dream in years. Plan in months. Act today.**

A personal planner for pursuing multiple ambitions without having to think about all of them at once.

<img src="docs/images/offline.svg" alt="Works offline." height="24" align="texttop"> &nbsp;Your data is saved on your device. No account or internet connection required.

**[Download the Windows beta](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/latest/download/Multi-Resolution-Planning-Setup-x64.exe)** · **[Download for Mac (experimental)](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/download/mac-experimental-1/Multi-Resolution-Planning.dmg)** · [Installation instructions](#download-and-install)

## The Core Idea — Varying Error Precision

Six months before a trip, you might book your flights and hotels. You probably wouldn’t decide which bus to take to the airport.

A week before your flight, that bus matters.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/precision-dark.gif">
  <img src="docs/images/precision.gif" width="100%" alt="As today moves toward a fixed flight date, the same five planning steps get shorter. Months before: book flights and hotels. Weeks before: airport bus or train? A week before: the 7:15 or 7:45 bus?">
</picture>

<p align="center"><strong>Same destination. Increasing precision with time.</strong></p>

## How It Started

The challenge was familiar: focusing on one task is difficult when other unfinished tasks keep hitting the back of the mind.

The idea came from connecting two dots:

<!-- Link the McMaster project to its public write-up once available. -->
<p align="center">
  <strong>Varying Error Precision</strong><br>
  <em>(internship project on Multi-Model Predictive Control at McMaster)</em><br>
  ＋<br>
  <strong><a href="https://www.youtube.com/watch?v=7xenaODYgLY">Brian Tracy on time management</a></strong><br>
  <em>(Who sadly passed away in <a href="https://www.legacy.com/legacy/notable-deaths/brian-tracy">November 2026</a>.)</em><br>
  ↓<br>
  <strong>Multi-Resolution Planning</strong>
</p>

## From four browser tabs to one application

The framework was developed in September 2025, starting with four browser tabs across Notion and Overleaf. Over time, it grew to include the Eisenhower Matrix and the Pomodoro Technique.

After 16 months of personal use, turning the framework into all-in-one so anyone could try it without having to recreate the setup.

## Download and install

### Windows (64-bit)

The installer is unsigned, so Windows may warn about an unknown publisher.

1. [Download the installer](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/latest/download/Multi-Resolution-Planning-Setup-x64.exe) to your computer’s **Downloads** folder. Starting it from a network drive can be slow.
2. Open the downloaded file and follow the instructions. The planner opens after the first installation. You can reopen it from the Start menu.

### Mac (experimental)

One download for Apple silicon and Intel Macs running macOS 13 or later. This build hasn’t been notarized by Apple, so macOS may block it on first launch.

1. [Download the Mac disk image](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/download/mac-experimental-1/Multi-Resolution-Planning.dmg).
2. Open `Multi-Resolution-Planning.dmg` and drag **Multi-Resolution Planning** onto **Applications**.
3. Eject the disk image in Finder, then open the planner from **Applications**.

**If macOS says it can’t verify the app:** Only if you trust the download, go to **System Settings → Privacy & Security** soon after trying to open it. Look for **Open Anyway** next to the planner and confirm if prompted. [Apple explains this option](https://support.apple.com/en-us/102445). It may not be available on a managed Mac.

If the option is missing or macOS reports damage or malware, stop. Don’t disable security settings.

**For testing:** Start with sample tasks. This Mac preview can import a Windows beta backup, but the current Windows beta can’t read backups saved by this preview. Keep your original backup.

### After installation

**First time?** Choose **Long-term Goal** for guided setup or **Not now** to start with an empty planner.

**Updating?** Export a backup, then quit the app (**⌘Q** on Mac). On Windows, run the new installer without uninstalling first. On Mac, replace the app in **Applications**.

**Moving to another computer?** Choose **Backups → Export backup** on the old computer. Transfer the `.mrp.json` file to the new one, then choose **Backups → Restore backup**. Restoring replaces the destination workspace rather than merging it.
