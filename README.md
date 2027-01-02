# Multi-Resolution Planning

**Dream in years. Plan in months. Act today.**

A personal planner for pursuing multiple ambitions without having to think about all of them at once.

<img src="docs/images/offline.svg" alt="Works offline." height="24" align="texttop"> &nbsp;Your data is saved on your device. No account or internet connection required.

**[Download for Windows](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/download/v2.0.0/Multi-Resolution-Planning-Setup-x64.exe)** · **[Download for Mac](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/download/v2.0.0/Multi-Resolution-Planning.dmg)** · [Installation instructions](#download-and-install)

## The Core Idea — Varying Error Precision

Six months before a trip, you might book your flights and hotels. You probably wouldn’t decide which bus to take to the airport.

A week before your flight, that bus matters.

<img src="docs/images/precision-dark.gif" width="100%" alt="As today moves toward a fixed flight date, the same five planning steps get shorter. Months before: book flights and hotels. Weeks before: airport bus or train? A week before: the 7:15 or 7:45 bus?">

<p align="center"><strong>Same destination. Increasing precision with time.</strong></p>

Trace each daily task back to a monthly plan, a short-term project and, ultimately, a long-term vision.

<img src="docs/images/planner-walkthrough.gif" width="100%" alt="Skill development goes from a long-term activity to a group of projects. A portfolio project leads to a monthly task. On January 1, a task moves from the matrix to the Day plan, is logged for 2 hours and checked off. Plan tomorrow copies only unfinished work to January 2, when another task is added.">

## How It Started

The challenge was familiar: focusing on one task is difficult when other unfinished tasks keep hitting the back of the mind.

The idea came from connecting two dots:

<p align="center">
  <strong><a href="https://rohit-dhamija.github.io/mcmaster/">Varying Error Precision</a></strong><br>
  <em>(Internship project on Multi-Model Predictive Control at McMaster)</em><br>
  <img src="docs/images/plus.svg" width="32" height="36" alt="Plus"><br>
  <strong><a href="https://www.youtube.com/watch?v=7xenaODYgLY">Brian Tracy on time management</a></strong><br>
  <em>(Who <a href="https://www.legacy.com/legacy/notable-deaths/brian-tracy">sadly passed away</a> in November 2026.)</em><br>
  <img src="docs/images/down.svg" width="32" height="40" alt="Leads to"><br>
  <strong>Multi-Resolution Planning</strong>
</p>

## From four browser tabs to one application

The framework was developed in September 2025, starting with four browser tabs across Notion and Overleaf. Over time, it grew to include the Eisenhower Matrix and the Pomodoro Technique.

After 16 months of personal use, the framework became an all-in-one tool so anyone could try it without having to recreate the setup.

## Download and install

### Windows (64-bit)

The installer is unsigned, so Windows may warn about an unknown publisher.

1. [Download the installer](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/download/v2.0.0/Multi-Resolution-Planning-Setup-x64.exe) to your computer’s **Downloads** folder. Starting it from a network drive can be slow.
2. Open the downloaded file and follow the instructions. The planner opens after the first installation. You can reopen it from the Start menu.

### Mac

One download for Apple silicon and Intel Macs running macOS 13 or later. This build hasn’t been notarized by Apple, so macOS may block it on first launch.

1. [Download the Mac disk image](https://github.com/Rohit-Dhamija/Multi-Resolution-Planning_beta/releases/download/v2.0.0/Multi-Resolution-Planning.dmg).
2. Open `Multi-Resolution-Planning.dmg` and drag **Multi-Resolution Planning** onto **Applications**.
3. Eject the disk image in Finder, then open the planner from **Applications**.

**If macOS says it can’t verify the app:** Only if you trust the download, go to **System Settings → Privacy & Security** soon after trying to open it. Look for **Open Anyway** next to the planner and confirm if prompted. [Apple explains this option](https://support.apple.com/en-us/102445). It may not be available on a managed Mac.

If the option is missing or macOS reports damage or malware, stop. Don’t disable security settings.

### After installation

**First time?** Choose **Long-term Goal** for guided setup or **Not now** to start with an empty planner.

**Updating?** Quit the app first (**⌘Q** on Mac). On Windows, run the new installer without uninstalling the previous version. On Mac, replace the app in **Applications**. Your plans and data are kept automatically.

**Moving to another computer?** Choose **Backups → Export backup** on the old computer. Transfer the `.mrp.json` file to the new one, then choose **Backups → Restore backup**. Restoring replaces the destination workspace rather than merging it.
