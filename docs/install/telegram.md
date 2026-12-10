# Capture from Telegram

Send text or a link to your bot, or forward a message from a channel. Stockpot saves it as a note
and can offer category buttons in the chat. You need a stockpot instance with its owner account
set up and a Telegram bot dedicated to that instance.

## Set up the bot

1. In Telegram, open BotFather, send `/newbot` and follow the prompts. Copy the token and keep it
   private. Use the bot only for this stockpot instance and leave its webhook unset.
   [Telegram's BotFather guide](https://core.telegram.org/bots/features#botfather)
2. Set `STOCKPOT_TELEGRAM_BOT_TOKEN` to that token in your server environment and leave
   `STOCKPOT_TELEGRAM_ALLOWED_USERS` unset. Apply the environment change and restart stockpot.
   Follow the environment instructions for [Docker](docker.md#configure) or
   [macOS](macos.md#configure).
3. Open a private chat with your new bot and send a message. In setup mode the reply tells you
   your own Telegram user ID. Setup saves no notes and replies at most once per chat per minute
   and 20 times per minute across all chats.
4. Add the ID from the reply to `STOCKPOT_TELEGRAM_ALLOWED_USERS` and restart stockpot again.
   For more than one account, use a comma- or space-separated list of up to 20 user IDs.
   Once the list is set, the bot handles only private chats with those users and silently
   ignores strangers. [Environment variables](../configure.md#environment-variables)

## Capture and choose a category

- Forward a channel post with text or a caption. Open stockpot and check the note for the post link
  and the channel name in its context. A private channel's link requires access to that channel.
- You can also send text or a web link directly. For an attachment, stockpot can save its caption.
  The attachment itself stays in Telegram. Send `/help` for a reminder in the chat.
- A new note starts without a category. When you have categories, the bot offers up to eight,
  putting a matching history category first when available. Tap one to see **Saved as** with the
  category name. Stockpot asks Telegram to remove the buttons when it can edit the message.
  A capture added to an existing note gets a reply without buttons.
- Use the buttons within 48 hours. Stockpot expires them when it clears capture records older
  than 48 hours. You can still change the note's category in stockpot.
  Stockpot does not record button presses, so if Telegram redelivers one after a restart, stockpot
  applies the category again and can overwrite a category you changed in stockpot in the meantime.
- After 30 captures in a minute across all allowed users, the next capture waits for the window
  to end. Stockpot pauses before confirming the rest of the batch and picks up pending updates
  when it resumes.

## What Telegram sees

Telegram already has the messages you send or forward to the bot. Stockpot replies with fixed
messages such as save acknowledgements, the sender's own ID in setup mode, and category names on
buttons and in **Saved as** replies. It never sends saved note text, context, links or cards back
to Telegram. See [what leaves your instance](../privacy.md#what-leaves-your-instance).

## Turn it off

Remove `STOCKPOT_TELEGRAM_BOT_TOKEN` from the server environment and restart stockpot. To
invalidate the old token, revoke it in BotFather. Captured notes stay in stockpot.
