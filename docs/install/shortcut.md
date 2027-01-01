# Capture from your iPhone

**Add to stockpot** saves terms, ideas and links from the share sheet, Siri or the Action button.
You need iOS 17 or later, the Shortcuts app and a stockpot instance your iPhone can reach over
HTTPS. Set `STOCKPOT_PUBLIC_ORIGIN` to an HTTPS address too, or the install button stays hidden. If
you use [Tailscale](tailscale.md), connect the iPhone to the same tailnet as your server.

The setup code holds the HTTPS address stockpot is open at when you create it. If your instance has
more than one, such as a tailnet name and a LAN name, open the one your iPhone can reach wherever you
capture. To switch to another address later, pair again from there.

## Install and pair

1. Sign in to stockpot on your iPhone and open **Settings › Devices › Install the Shortcut**,
   or use the Shortcut step of the first run.
2. Give this installation a name you can recognize later and tap **Create**. The setup code is
   shown once.
3. Tap **Copy and install** to copy the code and open the iCloud link. In Shortcuts, tap
   **Add Shortcut** and paste the code when asked for **Setup code**. If you need to copy it
   again while the pairing screen is open, tap **Copy**.
4. If the Shortcut is listed as **add-to-stockpot**, rename it to **Add to stockpot**: this guide
   uses that name, and Siri runs a Shortcut by its name.
5. Return to stockpot and tap **Done**. On the first runs, allow the Shortcut to copy to the
   clipboard and to connect to your stockpot address. iOS may ask again when you first share from
   Safari; choose **Always Allow**. Allow notifications if you want to see the Shortcut’s result
   banners.

## Run the Shortcut

- **Share sheet.** Open Safari’s share sheet, scroll to **Edit Actions**, and add **Add to
  stockpot** to Favourites so it appears near the top. If it’s missing, check **Show in Share
  Sheet** in the Shortcut’s details. After selecting text, open the page’s own share sheet, then
  tap **Add to stockpot** and a suggested category. The note gets both the selection and the page
  URL. In Safari’s Compact layout, the page’s **Share** is behind the **⋯** button, which adds a
  tap. **Share…** in the menu over the selected text sends only the text, without the URL.
  Chrome sends one or the other: **Share** in the menu over the selected text gives the text without
  the URL, and the browser’s own **Share** gives the page URL without the selection. Use Safari when
  you want both in one note. [Apple’s share sheet guide](https://support.apple.com/guide/shortcuts/apd163eb9f95/ios)
- **Siri.** Say “Add to stockpot.” With no shared input, the Shortcut asks “What’s the word,
  term or idea?” Dictate or type it, then pick a category when the menu appears.
- **Action button.** On an iPhone with an Action button, open **Settings › Action Button** and
  choose **Shortcut › Add to stockpot**. Hold the button, dictate or type, tap **Done**, then
  pick a category. [Apple’s Action button guide](https://support.apple.com/guide/shortcuts/apdfea15680b/ios)

## Menus and results

- **Save … as** offers up to three categories. Choose one to save for the nightly digest, or
  choose **All categories…** to see the full list. The menu can put the category of a matching
  note you saved earlier first. It fills any remaining slots in your category order after
  suggestions.
- **Which …?** offers meanings with their categories. Select a meaning to save, or choose
  **None of these…** to choose a category yourself.
- **Already seen** offers **Save as repeat**, **Open card** when a card exists, or
  **Different meaning…** to choose a category. **Open card** opens the card at
  `STOCKPOT_PUBLIC_ORIGIN`, so your iPhone must reach that address too. The repeat banner says when
  the repeat is due.
- **Research now…** saves and starts research when you choose a category. The result says
  **Researching** if the job was queued or is running. If research could not start, the note
  stays saved. To get a notification when a card is ready, enable stockpot notifications.
- **Private…** saves a private note after you choose a category. Only the term goes to the engine.

**Saved** can report a category and digest, a merge into an earlier note, or a save that succeeded
without starting research. If a save kept only the first 5,000 characters, the banner says so.
If a capture is too long for one note or exceeds the request size limit, the **Not saved** banner
asks you to paste a shorter selection from the clipboard. For a request size error, Shortcuts
shows the banner if iOS passes the server’s reply through.
If a **Not saved** banner mentions categories, follow its instructions to add a category in
Settings or run the Shortcut again after a category change.

## Offline and signed out

During capture the Shortcut replaces your clipboard with the text and any link before the first
request. You can paste it from there after a cancellation or failure.

- Cancelling a menu ends the run silently without saving the capture.
- For a failed or non-JSON server reply, **Can’t reach your server** is the fallback if
  Shortcuts reaches its response check.
- When the phone is offline, iOS can stop the request with its own network error. Offline runs do
  not queue a save.

An invalid setup code shows **This device is signed out**. After a device is revoked or the owner
password is reset, the Shortcut shows the same banner if iOS passes the server’s sign-out reply
to it. iOS may instead show its own alert for the failed request. Pair again from **Settings ›
Devices** to create a new device token. Tap **Copy** rather than **Copy and install**, then edit the
**Setup code** Text action in your existing copy and paste the new code. If you reinstall the Shortcut
instead, delete the old copy, or Siri and the Action button may keep running it.

## Privacy and lost phones

The Shortcut sends the captured text, the first URL it finds and the current menu step to your
stockpot instance. It sends the device token in the HTTPS authorization header. For the first
menu, the configured suggestion engine can receive the normalized term from your capture. The
separate context and URL fields stay on your server during this step. Stockpot skips engine
suggestions if the captured note text contains an HTTP or HTTPS URL. For later research, see
[what leaves your instance](../privacy.md#what-leaves-your-instance).

The setup code stays in your installed Shortcut. If Shortcuts iCloud Sync is enabled, the
installed copy can sync to your other Apple devices. Share this guide and keep your installed
copy and pairing code private. [Apple’s Shortcuts sync guide](https://support.apple.com/guide/shortcuts/apdb3a4240b0/ios)

If you lose a phone, use **Settings › Devices** on another device to revoke that installation.
Other device tokens still work. Any synced copy using the revoked token will need to pair again.
