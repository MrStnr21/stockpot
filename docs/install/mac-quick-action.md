# Capture on a Mac with a Quick Action

**Save to stockpot** saves the text you have selected in any app as a note. Run it with a hotkey or
from the app's **Services** menu. It asks no questions: the note starts without a category, and you
can set one in stockpot.

You need a stockpot instance your Mac can reach over HTTPS, such as through
[Tailscale](tailscale.md). If stockpot runs on the same Mac, its loopback address
(`http://127.0.0.1:4321`) works too. Any other plain HTTP address is refused, because it would show
the device token to the network.

## Install

In Terminal, in a clone of the stockpot repository, copy the Quick Action to your Services folder:

```sh
mkdir -p ~/Library/Services
cp -R 'packages/app/shortcuts/Save to stockpot.workflow' ~/Library/Services/
```

It is a plain Automator workflow. To read what it runs, open it in Automator or see
[`save-to-stockpot.sh`](../../packages/app/shortcuts/save-to-stockpot.sh).

## Pair

1. Sign in to stockpot and open **Settings › Devices › Add a device**. Name it after this Mac and
   copy the token, which is shown only once.
2. In Terminal, run this command with your own server address, without a path or a trailing slash:

   ```sh
   security add-generic-password -U -s 'stockpot Quick Action' -a 'https://stockpot.example.ts.net' -w
   ```

3. Paste the token when Terminal asks for the password data, and again when it asks to retype it.
   Nothing appears as you paste. Copy something else afterwards, so the token does not stay on the
   clipboard.

The token is now in your login keychain. Keep `-w` last and without a value: a token typed into the
command itself would stay in your shell history.

## Set the hotkey

1. Open **System Settings › Keyboard › Keyboard Shortcuts… › Services** and expand **Text**.
2. Turn on **Save to stockpot**. If it is missing, log out and back in.
3. Double-click **none** next to it and press a combination that your apps do not use, such as
   Control-Option-Command-S.

To try it, select a few words in TextEdit and press the hotkey. A notification says **Saved to
stockpot**, and the note is in **Notes**. macOS may first ask whether to allow notifications. Apps
that do not support macOS services do not offer the Quick Action.
[Apple's guide to Services shortcuts](https://support.apple.com/guide/mac-help/mchlp1012/mac)

## Results

- **Saved to stockpot** means that the server stored the note. If you saved the same term earlier,
  the text can join that note instead of making a new one.
- The first 1,000 characters become the note and the next 4,000 its context. Nothing is saved from
  a longer selection.
- Only the text is sent. The Quick Action does not know the page's address, so select the link too
  if you want to keep it.
- When a save fails, macOS also shows an alert with the reason, even if notifications are off.
  Nothing is queued: your selection is unchanged, so press the hotkey again. The Quick Action never
  changes your clipboard.

| Message                         | What to do                                                             |
| ------------------------------- | ---------------------------------------------------------------------- |
| This Mac is not paired          | [Pair](#pair) it, and unlock the login keychain if macOS asks.         |
| This Mac is signed out          | The device was revoked or the owner password was reset. Pair it again. |
| The server address is not valid | Remove the pairing, then pair with an `https://` address and no path.  |
| Can’t reach your server         | Check the connection and Tailscale, then try again.                    |

## Privacy and removal

The Quick Action sends the selected text and the device token to your stockpot instance and nowhere
else. Programs running as you can read the token from the keychain with the same `security`
command, so give this Mac a device of its own. Research later sends the note to your engine as for
any other note; see [what leaves your instance](../privacy.md#what-leaves-your-instance).

If you lose the Mac, revoke its device in **Settings › Devices**. To move to another server or stop
using the Quick Action, remove the pairing:

```sh
security delete-generic-password -s 'stockpot Quick Action'
```

To uninstall it, also delete `Save to stockpot.workflow` from `~/Library/Services`. Your notes stay
in stockpot.
