# Build and publish the Shortcut and the Quick Action

From the repository root, regenerate the plists of both and check their structure.

```sh
bun run -F @stockpot/app shortcut:build
bun run -F @stockpot/app test shortcuts
```

The build writes [`add-to-stockpot.shortcut.plist`](add-to-stockpot.shortcut.plist) and runs
`plutil -lint` on macOS. Commit the rebuilt plist with changes to the definition. The structure
spec compares the committed plist with a fresh render and checks that the default **Setup code**
is empty.

## Save to stockpot

The build also writes the Mac Quick Action, `Save to stockpot.workflow`, from
[`quick-action.ts`](quick-action.ts) and the script it runs,
[`save-to-stockpot.sh`](save-to-stockpot.sh). Edit those files rather than the workflow, and commit
the rebuilt workflow with them. It needs no signing: owners copy it from the repository, as the
[Mac guide](../../../docs/install/mac-quick-action.md) describes.

The specs run the script against the real notes route, with stand-ins for the keychain and the
notification. Reading the selection needs macOS, so those cases are skipped on other systems. After
a change, follow the guide on a Mac with a test instance: press the hotkey in a few apps, then try
an offline run and a revoked device.

## Add to stockpot

The release maintainer signs the plist on a Mac signed in to iCloud, with access to Apple's
signing service. Run this from the repository root after the plist is committed. `shortcuts sign` rejects
an input file without the `.shortcut` extension, so the commands sign a renamed copy.

```sh
artifact_dir=$(mktemp -d)
cp packages/app/shortcuts/add-to-stockpot.shortcut.plist "$artifact_dir/unsigned.shortcut"
shortcuts sign --mode anyone \
  --input "$artifact_dir/unsigned.shortcut" \
  --output "$artifact_dir/Add to stockpot.shortcut"
open "$artifact_dir/Add to stockpot.shortcut"
```

Shortcuts names the import after the file, and the iCloud link keeps that name, so check that it reads
**Add to stockpot**. Import it in Shortcuts on the Mac and inspect the actions, including the empty
**Setup code** Text action and its import question. Share this generic copy using **Copy iCloud Link**. Keep
the signed binary, which carries the signing identity, out of git. Keep any copy with a filled
setup code out of the release. [Apple’s sharing guide](https://support.apple.com/guide/shortcuts/apdf01f8c054/ios)

Set `shortcutInstallUrl` in [`links.ts`](../src/features/settings/shared/links.ts) to the iCloud
link and record the commit that produced the plist in a comment. Repeat these steps after each
plist change so the published Shortcut matches its source.

On an iPhone, open the iCloud link, confirm that the setup question appears and pair with a test
instance over HTTPS. Run it once from Safari to answer the permission prompts. Then, with the
Shortcut in Favourites, check that a Safari selection lands with its page URL in at most three
taps, using the page’s **Share** button rather than the menu over the selection. Try Siri, the
Action button on a supported model, cancellation and an offline run. Revoke the test device, then pair again and repeat the check after resetting
the test instance’s owner password. CI checks that the built plist reads the route’s nested
errors and uses **This device is signed out** for `unauthorized`. For `body_too_large`, the
**Not saved** banner asks you to paste a shorter selection from the clipboard. On the iPhone,
confirm whether Shortcuts displays the corresponding banner or iOS stops first with its own
alert for a 401 or 413 response.
The pairing steps are in the [iPhone guide](../../../docs/install/shortcut.md).
