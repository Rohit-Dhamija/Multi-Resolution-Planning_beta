# Your data in Multi-Resolution Planning

The desktop planner works offline. It has no account, cloud sync, analytics or built-in update checks. You download updates yourself, outside the app. Links in the GitHub README open external sites in your browser.

## Local files

**Backups** shows the location of your workspace. The installed app keeps it outside the application folder:

- Windows: `%LOCALAPPDATA%\MultiResolutionPlanning\workspace.json`
- macOS: `~/Library/Application Support/MultiResolutionPlanning/workspace.json`

The same folder can hold a previous save and recovery copies from a restore, a format upgrade or a damaged workspace. These copies can contain older entries even after you edit or remove them. They are not a substitute for a backup on a different device.

The planner does not encrypt these files. Someone with access to them can read them. Your operating system, backup software or folder provider may copy files independently. The desktop app uses generic notification text rather than your task names or notes.

## Backups and sharing

**Backups → Export backup** saves your complete workspace, including journal entries and history, in a `.mrp.json` file. Store it somewhere you trust. Restoring replaces the current workspace; it does not combine two devices’ edits. An exported day or chart is not a full backup.

If you open the standalone HTML build in a browser, it uses separate browser storage. Moving the HTML file, changing browser profiles or clearing site data can make your plans unavailable. Export a backup before making changes.

Do not attach real backups or unredacted screenshots to public issues. Reproduce problems with fictional tasks instead.
