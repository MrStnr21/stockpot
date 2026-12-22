# stockpot

> Toss in the scraps of your day. Wake up to broth.

**Work in progress.** Nothing here runs as a product yet: the repository is being set up, and the
first release is tracked in [#76](https://github.com/MrStnr21/stockpot/issues/76).

stockpot is a self-hosted inbox for the unfamiliar terms, words and ideas you run into during the
day. Drop them in from your phone or your desktop; overnight, a language model of your choice
researches each one, and in the morning you get a short digest of cards to read.

## Documentation

Read it on the [documentation site](https://mrstnr21.github.io/stockpot/), or here in the repository:

- [Run stockpot with Docker](docs/install/docker.md)
- [Run stockpot on a Mac](docs/install/macos.md)
- [Serve stockpot over HTTPS with Tailscale](docs/install/tailscale.md)
- [Capture from your iPhone with Shortcuts](docs/install/shortcut.md)
- [Capture on a Mac with a Quick Action](docs/install/mac-quick-action.md)
- [Capture from Telegram](docs/install/telegram.md)
- [Connect an agent over MCP](docs/install/mcp.md)
- [Back up and restore the database](docs/install/restore.md)
- [Configure stockpot](docs/configure.md)
- [Engines](docs/engines.md)
- [Privacy](docs/privacy.md)
- [Security checklist](docs/security.md)
- [Frequently asked questions](docs/faq.md)

## Operator skills

These four skills follow the [Agent Skills](https://agentskills.io/specification) format.

- `stockpot-deploy` guides you through installing stockpot with Docker or as a macOS LaunchAgent.
- `stockpot-configure` guides you through settings changes and HTTPS setup.
- `stockpot-operate` covers backups, updates, restores and service maintenance.
- `stockpot-troubleshoot` diagnoses problems with health checks and filtered logs.

Copy the folders into the skills folder of a tool that supports the format. Many tools read
`~/.agents/skills/` for every project; others use a folder of their own, so check your tool's
documentation.

```sh
git clone https://github.com/MrStnr21/stockpot.git
mkdir -p ~/.agents/skills
cp -R stockpot/skills/stockpot-* ~/.agents/skills/
```

To update the skills, copy the folders again from a newer checkout. A tool using them runs only the
read-only checks listed in each skill. It gives you the guide commands to run in your own terminal,
and asks for confirmation before handing over steps that delete data, restore a backup, go back a
version or widen access. Keep settings, keys and the setup code to yourself.

## Development

stockpot is a [Bun](https://bun.sh) workspace: an [Astro](https://astro.build) server with
[Svelte](https://svelte.dev) components and [Tailwind CSS](https://tailwindcss.com), in
`packages/app`, and shared UI primitives in `packages/ui`.

```sh
bun install
bun run dev     # http://localhost:4321
bun run build
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the full check list and how branches, commits and
pull requests are written. The rules the code follows are in [docs/](docs/): the
[engineering principles](docs/principles.md), the [architecture](docs/architecture.md) and the
[contributor guidelines](docs/guidelines/README.md). What comes next is in the
[roadmap](ROADMAP.md).

## License

stockpot is free software, licensed under the GNU Affero General Public License, version 3 or any
later version (AGPL-3.0-or-later): see [LICENSE](LICENSE). If you run a modified version for others
over a network, offer them its source. Third-party packages keep their own licences, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
