# Frequently asked questions

## Is there a hosted version of stockpot?

No. Every instance is [run by its owner](principles.md#out-of-scope-for-v01).

## Can several people share an instance?

Each instance supports [one owner](principles.md#decisions).

## Which models can I use?

You can configure [Gemini](engines.md#the-gemini-engine), a local or hosted
[OpenAI-compatible endpoint](engines.md#the-openai-compatible-engine), or a model through a
[command-line agent](engines.md#the-agent-command) you already use.

## Do I need Tailscale?

Tailscale is optional. [It gives you a private HTTPS route](install/tailscale.md) to your instance.
If you expose stockpot on the internet, follow the [public deployment guidance](security.md#running-exposed).

## Can I save a note while the server is offline?

Saving a note in the web app [requires the server](principles.md#out-of-scope-for-v01).

## Where is my data and how do I back it up?

The database is `stockpot.db` in the [data directory](configure.md#environment-variables).
stockpot makes [daily backups](install/restore.md#the-daily-backup) in the `backups/` folder.
Copy that folder somewhere else so you have a copy if you lose the disk.

## What if I forgot my password?

Follow the [password reset instructions](configure.md#first-run-and-signing-in). Creating the
owner again ends old sessions and revokes device tokens, so you'll need to pair your devices again.

## Can I change the code?

Yes, under the [AGPL](../README.md#license). If you run a modified version for others over a
network, offer them its source and point [`STOCKPOT_SOURCE_URL`](configure.md#environment-variables)
at your fork.

## How do I report a security flaw?

Use the [private reporting instructions](../SECURITY.md#reporting-a-vulnerability).
